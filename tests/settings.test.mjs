import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, PROVIDERS, normalizeSubreddit, normalizeAuthor, isExempt,
  customEndpoint, sanitizeSettings, engineConfigured } from '../extension/lib/settings.mjs';

test('clean defaults and independent lists for every consumer', () => {
  const s = sanitizeSettings(null);
  assert.deepEqual(s, DEFAULTS);
  s.exemptSubs.push('example');
  assert.deepEqual(sanitizeSettings().exemptSubs, []);
  assert.equal(s.deepseekKey, '');
  assert.equal(PROVIDERS.claude.base, 'https://api.anthropic.com/v1');
});
test('canonical identities; invalid or confused prefixes do not exempt content', () => {
  assert.equal(normalizeSubreddit(' /r/LocalLLaMA '), 'localllama');
  assert.equal(normalizeAuthor('/u/Example-17'), 'example-17');
  assert.equal(normalizeSubreddit('u/foo'), '');
  assert.equal(normalizeAuthor('r/foo'), '');
  const s = {exemptSubs:['R/Example', 'example', null, 'foo/bar'], exemptAuthors:['u/Test_User']};
  assert.deepEqual(sanitizeSettings(s).exemptSubs, ['example']);
  assert.ok(isExempt(s, 'r/Example', null));
  assert.ok(isExempt(s, {subreddit:'elsewhere', author:'Test_User'}));
  assert.ok(!isExempt(s,'examples','TestUser'));
});
test('reject unknown keys, bad booleans, strategy and inherited provider names', () => {
  const s = sanitizeSettings({weird:1, replyOn:false, readOn:'false', replyLang:null, provider:'__proto__'});
  assert.equal(s.replyOn,false);
  assert.equal(s.readOn,true);
  assert.equal(s.replyLang,'follow');
  assert.equal(s.provider,'deepseek');
  assert.equal('weird' in s,false);
});
test('cloud engines need model and key; a local model works without a key', () => {
  assert.equal(engineConfigured(DEFAULTS),false);
  for (const provider of ['claude','openai','deepseek','gemini']) {
    assert.equal(engineConfigured({provider, [provider+'Key']:' test '}),true);
    assert.equal(engineConfigured({provider, [provider+'Key']:' ', customModel:'local'}),false);
  }
  assert.ok(engineConfigured({provider:'custom', customModel:'llama'}));
  for (const url of ['http://remote.test','file:///tmp/x','https://user:pass@example.com/v1','https://example.com/?token=test']) {
    assert.throws(() => customEndpoint(url));
    assert.equal(engineConfigured({provider:'custom', customModel:'m', customBase:url}),false);
  }
});
