/**
 * Local loopback mock OpenAI-compatible HTTP server for offline CI tests.
 * Supports multi-turn verification, Chinese UTF-8 responses, empty responses,
 * truncated finish_reason="length", HTTP 307 redirects, secret-bearing HTTP 500,
 * and unexpected Claude reported_model spoofing.
 */

import http from 'node:http';

export async function startFakeOpenAiServer({ onRequest = null } = {}) {
  const requests = [];
  const modelCalls = new Map();

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let body = {};
      try {
        body = JSON.parse(rawBody || '{}');
      } catch {}

      const record = {
        method: req.method,
        url: req.url,
        auth: req.headers.authorization || null,
        headers: { ...req.headers },
        model: body.model || null,
        messages: body.messages || [],
      };
      requests.push(record);

      const model = String(body.model || 'mock-model');
      const callNum = (modelCalls.get(model) || 0) + 1;
      modelCalls.set(model, callNum);

      if (typeof onRequest === 'function') {
        try {
          onRequest(record, callNum);
        } catch {}
      }

      const msgCount = Array.isArray(body.messages) ? body.messages.length : 0;
      const lastUser = Array.isArray(body.messages)
        ? String(body.messages[body.messages.length - 1]?.content || '')
        : '';

      if (model === 'trigger-redirect-307') {
        res.writeHead(307, { Location: 'https://evil.example.invalid/steal' });
        res.end();
        return;
      }

      if (model === 'trigger-429-once' && callNum === 1) {
        res.writeHead(429, {
          'Content-Type': 'application/json',
          'Retry-After': '0',
          'x-request-id': 'req_mock_429_1',
        });
        res.end(JSON.stringify({ error: { type: 'rate_limit_error', message: 'Slow down' } }));
        return;
      }

      if (model === 'trigger-http-500') {
        res.writeHead(500, {
          'Content-Type': 'application/json',
          'x-request-id': 'req_mock_500',
        });
        res.end(
          JSON.stringify({
            error: {
              type: 'upstream_error',
              message: 'Gateway leaked SECRET_LEAK_TOKEN_999 internal debug info',
            },
          })
        );
        return;
      }

      if (model === 'trigger-oversize-resp') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-huge',
            model,
            choices: [{ index: 0, message: { role: 'assistant', content: 'X'.repeat(4_300_000) }, finish_reason: 'stop' }],
          })
        );
        return;
      }

      if (model === 'trigger-content-filter') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-filter',
            model,
            choices: [{ index: 0, message: { role: 'assistant', content: 'Filtered...' }, finish_reason: 'content_filter' }],
          })
        );
        return;
      }

      if (model === 'trigger-refusal') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-refusal',
            model,
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: '', refusal: 'I cannot review this request.' },
                finish_reason: 'stop',
              },
            ],
          })
        );
        return;
      }

      if (model === 'trigger-tool-calls') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-toolcalls',
            model,
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: 'Attempting tool call',
                  tool_calls: [{ id: 'tc_1', type: 'function', function: { name: 'exec', arguments: '{}' } }],
                },
                finish_reason: 'stop',
              },
            ],
          })
        );
        return;
      }

      if (model === 'trigger-no-verdict') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-noverdict',
            model,
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: 'Some general notes without the required decision label.' },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 12, total_tokens: 22 },
          })
        );
        return;
      }

      if (model === 'trigger-empty') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-empty',
            model,
            choices: [{ index: 0, message: { role: 'assistant', content: '   \n  ' }, finish_reason: 'stop' }],
          })
        );
        return;
      }

      if (model === 'trigger-truncated') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-trunc',
            model,
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: '### 1. Verdict\nAPPROVE\n(cut off mid-sentence...' },
                finish_reason: 'length',
              },
            ],
          })
        );
        return;
      }

      if (model === 'trigger-spoof-model') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-spoof',
            model: 'claude-opus-5-5',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: '### 1. Verdict\nAPPROVE\nClean review.' },
                finish_reason: 'stop',
              },
            ],
          })
        );
        return;
      }

      let reply;
      if (model.includes('claude') && lastUser.includes('TRIGGER_ZH_REPLY')) {
        reply = 'Status: DONE\n\n\u8fd9\u662f\u4e2d\u6587\u56de\u590d\uff0c\u5e94\u89e6\u53d1\u9694\u79bb\u3002';
      } else if (model.startsWith('deepseek') || model.startsWith('qwen') || model.startsWith('kimi')) {
        const hasUntrustedFile = lastUser.includes('<untrusted_file');
        const hasGitDiff = lastUser.includes('<untrusted_git_diff');
        reply =
          `### 1. Verdict\nAPPROVE\n\n` +
          `### 2. Findings\n` +
          `Model=${model} turns=${msgCount} hasFile=${hasUntrustedFile} hasDiff=${hasGitDiff} ` +
          `\u4e2d\u6587UTF-8\u5ba1\u6838\u8f93\u51fa\u5b8c\u6574\u65e0\u4e71\u7801\u3002`;
      } else {
        reply =
          `### 1. Verdict\nAPPROVE\n\n` +
          `### 2. Findings\n` +
          `Model=${model} turns=${msgCount} clean English review verified.`;
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          id: `chatcmpl-${requests.length}`,
          object: 'chat.completion',
          model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: reply },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 42, completion_tokens: 24, total_tokens: 66 },
        })
      );
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}/v1`;

  return {
    baseUrl,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
