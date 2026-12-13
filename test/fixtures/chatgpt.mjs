export async function installChatGPTFixture(electronApp) {
  await electronApp.evaluate(({ shell }) => {
    const assert = process.getBuiltinModule('node:assert/strict');
    const { generateKeyPairSync, sign, createHash } = process.getBuiltinModule('node:crypto');
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const nativeFetch = globalThis.fetch;
    const issuer = 'https://auth.openai.com';
    const api = 'https://api.openai.com/v1';
    const clientId = 'schachatelier-test';
    const access = 'synthetic-only-access-token';
    const refresh = 'synthetic-only-refresh-token';
    const keyId = 'schachatelier-fixture-key';
    let authRequest;
    let lastRequest;
    let requests = 0;
    let failResponse = false;
    let decline = false;
    let badStateStatus;
    let mastersRequests = 0;
    let longReply;
    let unblock;
    let nextLong = false;
    let released = false;

    function idToken() {
      const now = Math.floor(Date.now() / 1000);
      const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
      const claims = { iss: issuer, aud: clientId, iat: now, exp: now + 3600, sub: 'synthetic-user',
        nonce: authRequest.searchParams.get('nonce'), email: 'chess-fixture@example.test' };
      const part = encode({ alg: 'RS256', kid: keyId }) + '.' + encode(claims);
      return part + '.' + sign('sha256', Buffer.from(part), privateKey).toString('base64url');
    }

    shell.openExternal = async value => {
      authRequest = new URL(value);
      assert.equal(authRequest.origin, issuer);
      assert.equal(authRequest.searchParams.get('client_id'), 'dynamic_agent_client');
      assert.equal(authRequest.searchParams.get('code_challenge_method'), 'S256');
      assert.match(authRequest.searchParams.get('ext_agent_host_id'), /^urn:uuid:/);
      assert.match(authRequest.searchParams.get('scope'), /chatgpt\.tokens\.use\.direct/);
      const callback = new URL(authRequest.searchParams.get('redirect_uri'));
      assert.equal(callback.hostname, '127.0.0.1');
      callback.searchParams.set('code', 'fake-auth-code');
      callback.searchParams.set('client_id', clientId);
      callback.searchParams.set('state', 'wrong-state');
      const bad = await nativeFetch(callback);
      badStateStatus = bad.status;
      await bad.text();
      callback.searchParams.set('state', authRequest.searchParams.get('state'));
      if (decline) callback.searchParams.set('error', 'access_denied');
      // OAuth callback may arrive before the application's openBrowser promise resolves.
      await (await nativeFetch(callback)).text();
    };

    globalThis.fetch = async (resource, options) => {
      const url = resource instanceof Request ? resource.url : String(resource);
      const headers = new Headers(options?.headers || (resource instanceof Request ? resource.headers : undefined));
      if (url.startsWith('https://explorer.lichess.org/masters?')) {
        assert.equal(headers.has('Authorization'), false);
        assert.ok(new URL(url).searchParams.get('fen'));
        mastersRequests++;
        return Response.json({ white: 600, black: 100, draws: 300, moves: [
          { uci: 'e2e4', san: 'e4', white: 250, black: 50, draws: 100 },
        ] });
      }
      switch (url) {
        case issuer + '/.well-known/openid-configuration':
          return Response.json({ issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', jwks_uri: issuer + '/jwks' });
        case issuer + '/jwks':
          return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: keyId, alg: 'RS256', use: 'sig' }] });
        case issuer + '/token': {
          const values = new URLSearchParams(options.body);
          assert.equal(values.get('client_id'), clientId);
          assert.equal(values.get('code'), 'fake-auth-code');
          const challenge = createHash('sha256').update(values.get('code_verifier')).digest('base64url');
          assert.equal(challenge, authRequest.searchParams.get('code_challenge'));
          return Response.json({ access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: 3600,
            scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', id_token: idToken() });
        }
        case api + '/models':
          assert.equal(headers.get('Authorization'), 'Bearer ' + access);
          return Response.json({ models: [{ slug: 'gpt-6.2-sol', display_name: 'GPT-6.2 Sol', visibility: 'list' }] });
        case api + '/responses': {
          assert.equal(headers.get('Authorization'), 'Bearer ' + access);
          lastRequest = JSON.parse(typeof options?.body === 'string' ? options.body : await resource.text());
          requests++;
          if (failResponse) return Response.json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } }, { status: 429 });
          const turn = JSON.parse(lastRequest.input.at(-1).content);
          const slow = nextLong;
          nextLong = false;
          if (slow && !released) await new Promise(resolve => { unblock = resolve; });
          const answer = JSON.stringify({ text: slow ? longReply : 'Prüfe zuerst die Aktivität der Figuren.',
            evidence: turn.stellung.lines.length ? [turn.stellung.lines[0].id] : [] });
          const body = [
            'data: ' + JSON.stringify({ type: 'response.output_text.delta', delta: answer }),
            'data: ' + JSON.stringify({ type: 'response.completed', response: { status: 'completed' } }),
          ].join('\n\n') + '\n\n';
          return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
        }
        default:
          throw new Error('Ziele außerhalb der synthetischen Test-Gegenstelle sind gesperrt: ' + url);
      }
    };
    globalThis.chessTutorFixture = {
      observe: () => ({ lastRequest, requests, badStateStatus, mastersRequests }),
      prepareLong: text => { longReply = text; nextLong = true; released = false; },
      release: () => { released = true; unblock?.(); unblock = undefined; },
      fail: () => { failResponse = true; },
      decline: () => { decline = true; },
      accept: () => { decline = false; },
    };
  });
}
