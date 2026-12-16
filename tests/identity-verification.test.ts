import test from "node:test";
import assert from "node:assert/strict";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { createIdentityVerifier } from "fuse-platform";

const PROJECT = "fuse-test-project";
// ---- sign-in verification ----

async function signer() {
  const { publicKey, privateKey } = await generateKeyPair("RS256"),
    jwk = {
      ...(await exportJWK(publicKey)),
      kid: "key-1",
      alg: "RS256",
      use: "sig",
    };
  const now = 1_800_000_000_000,
    seconds = Math.floor(now / 1000);
  const verify = createIdentityVerifier(
    PROJECT,
    createLocalJWKSet({ keys: [jwk] }),
    () => now,
  );
  // Every token is signed with the published key unless a case says otherwise, so each case fails on the one claim it names.
  const sign = (claims: Record<string, unknown> = {}, key = privateKey) => {
    const text = (name: "iss" | "aud" | "sub") =>
      typeof claims[name] === "string" ? claims[name] : undefined;
    return new SignJWT({
      firebase: { sign_in_provider: "google.com" },
      auth_time: seconds - 60,
      ...claims,
    })
      .setProtectedHeader({ alg: "RS256", kid: "key-1" })
      .setIssuer(text("iss") ?? `https://securetoken.google.com/${PROJECT}`)
      .setAudience(text("aud") ?? PROJECT)
      .setSubject(text("sub") ?? "uid123")
      .setIssuedAt(seconds - 60)
      .setExpirationTime(
        typeof claims.exp === "number" ? claims.exp : seconds + 3000,
      )
      .sign(key);
  };
  return { verify, sign, seconds };
}

test("a Firebase ID token for this project resolves to its account", async () => {
  const { verify, sign } = await signer();
  assert.equal(await verify(await sign()), "uid123");
});

test("anything else is a guest: wrong project, issuer, provider, key, algorithm, time or shape", async () => {
  const { verify, sign, seconds } = await signer(),
    other = await generateKeyPair("RS256");
  const cases: Record<string, string> = {
    "another project audience": await sign({ aud: "someone-else" }),
    "another issuer": await sign({
      iss: "https://securetoken.google.com/someone-else",
    }),
    "a Google account token rather than a Firebase one": await sign({
      iss: "https://accounts.google.com",
    }),
    "a key Google did not publish": await sign({}, other.privateKey),
    "an expired token": await sign({ exp: seconds - 3600 }),
    "a password account": await sign({
      firebase: { sign_in_provider: "password" },
    }),
    "an anonymous account": await sign({
      firebase: { sign_in_provider: "anonymous" },
    }),
    "no provider claim": await sign({ firebase: undefined }),
    "a sign-in from the future": await sign({ auth_time: seconds + 3600 }),
    "no sign-in time": await sign({ auth_time: undefined }),
    "an unsigned token": `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: "uid123", aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}` })).toString("base64url")}.`,
    garbage: "not-a-token",
    nothing: "",
    "an oversized token": "a".repeat(5000),
  };
  for (const [label, value] of Object.entries(cases))
    assert.equal(await verify(value), undefined, label);
  assert.equal(
    await verify(await sign({ sub: "has/slash" })),
    undefined,
    "a subject that could not be a document id",
  );
  assert.equal(
    await verify(await sign({ sub: "__reserved__" })),
    undefined,
    "a subject Firestore reserves",
  );
  assert.throws(() => createIdentityVerifier("Not A Project"));
});
