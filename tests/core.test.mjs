import test from 'node:test';
import assert from 'node:assert/strict';

import {
  claudeReply,
  claudeStreamBatch,
  countScripts,
  createStreamParser,
  formatBatchPrompt,
  geminiStreamBatch,
  googleTranslate,
  oaiReply,
  oaiStreamBatch,
  wrongLang,
} from '../extension/lib/core.mjs';

test('script counting and wrongLang guards prevent untranslated output', () => {
  assert.deepEqual(countScripts('Hello world [[L0]] r/SaaS https://example.com'), { han: 0, words: 2 });
  assert.equal(wrongLang({ to: 'zh', text: 'This is a real English Reddit post' }, 'Still English only'), true);
  assert.equal(wrongLang({ to: 'zh', text: 'This is a real English Reddit post' }, '这是一个真实的英文帖子'), false);
  assert.equal(wrongLang({ to: 'en', text: '这是一段中文' }, '还是中文'), true);
  assert.equal(wrongLang({ to: 'en', text: '这是一段中文' }, 'This is natural English'), false);
});

test('stream parser emits partial and final OK/BLOCK items without trailing newline', () => {
  const partials = [];
  const finals = [];
  const parser = createStreamParser(
    (id, res) => finals.push([id, res]),
    (id, res) => partials.push([id, res.text]),
  );

  parser.push('@@1 OK\n第一行');
  parser.push('\n第二行 [[L0]]\n@@2 BLOCK\n你这个蠢货');
  parser.end();

  assert.equal(finals.length, 2);
  assert.deepEqual(finals[0], ['1', { text: '第一行\n第二行 [[L0]]', abusive: false }]);
  assert.deepEqual(finals[1], ['2', { text: '你这个蠢货', abusive: true }]);
  assert.ok(partials.some(([id, t]) => id === '2' && t === '你这个蠢货'));
});

test('formatBatchPrompt writes clean @@id headers', () => {
  const prompt = formatBatchPrompt([
    { id: '1', to: 'zh', text: 'Hello' },
    { id: '2', to: 'en', text: '你好' },
  ]);
  assert.equal(prompt, '@@1 into Simplified Chinese\nHello\n\n@@2 into English\n你好');
});

function sseResponse(lines) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const l of lines) controller.enqueue(enc.encode(l + '\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

test('OpenAI, Claude, Gemini streaming + reply + Google placeholder roundtrip', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('chat/completions')) {
        const body = JSON.parse(init.body);
        if (body.stream) {
          return sseResponse([
            'data: {"choices":[{"delta":{"content":"@@a1 OK\\n你好世界"}}]}',
            'data: [DONE]',
          ]);
        }
        return Response.json({ choices: [{ message: { content: 'Sounds fair tbh.' } }] });
      }
      if (String(url).includes('api.anthropic.com')) {
        assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], 'true');
        return sseResponse([
          'data: {"type":"content_block_delta","delta":{"text":"@@c1 OK\\n克劳德译文"}}',
        ]);
      }
      if (String(url).includes('generativelanguage.googleapis.com')) {
        return sseResponse([
          'data: {"candidates":[{"content":{"parts":[{"text":"@@g1 OK\\n双子座译文"}]}}]}',
        ]);
      }
      if (String(url).includes('translate.googleapis.com')) {
        return Response.json([[['测试文本 __ZFRTOK0__ 结尾', 'test [[L0]] end']]]);
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const oaiOut = [];
    await oaiStreamBatch({ base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'k' }, [{ id: 'a1', to: 'zh', text: 'Hello world' }], (id, r) => oaiOut.push([id, r.text]));
    assert.deepEqual(oaiOut, [['a1', '你好世界']]);
    assert.equal(await oaiReply({ base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'k' }, '听起来挺合理'), 'Sounds fair tbh.');

    const claudeOut = [];
    await claudeStreamBatch({ model: 'claude-sonnet-4-20250514', apiKey: 'ak' }, [{ id: 'c1', to: 'zh', text: 'Hi' }], (id, r) => claudeOut.push([id, r.text]));
    assert.deepEqual(claudeOut, [['c1', '克劳德译文']]);

    const geminiOut = [];
    await geminiStreamBatch({ model: 'gemini-2.5-flash', apiKey: 'gk' }, [{ id: 'g1', to: 'zh', text: 'Hi' }], (id, r) => geminiOut.push([id, r.text]));
    assert.deepEqual(geminiOut, [['g1', '双子座译文']]);

    const gText = await googleTranslate('test [[L0]] end', 'zh');
    assert.equal(gText, '测试文本 [[L0]] 结尾');
    assert.equal(typeof claudeReply, 'function');
  } finally {
    globalThis.fetch = origFetch;
  }
});
