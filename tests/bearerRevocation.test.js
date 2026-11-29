import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import User from '../Models/User.js';
import requireAuth from '../middleware/requireAuth.js';
import { createAppToken } from '../auth/jwt.js';
test('extension logout revokes old JWTs while preserving an explicit new sign-in', async t => {
    const previous = process.env.JWT_SECRET; process.env.JWT_SECRET = 'test-only-revocation-secret';
    t.after(() => { if (previous === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previous; });
    const user = { userId: 'owner', _id: { toString: () => 'local-id' }, authVersion: 0 };
    t.mock.method(User, 'findOne', async filter => { assert.deepEqual(filter, { userId: 'owner' }); return user; });
    const run = async token => {
        let authorized = false;
        const response = { status(code) { this.code = code; return this; }, json() {} };
        await requireAuth({ headers: { authorization: 'Bearer ' + token } }, response, () => { authorized = true; });
        return { authorized, code: response.code };
    };
    const old = createAppToken(user);
    assert.equal((await run(old)).authorized, true);
    user.authVersion++;
    assert.deepEqual(await run(old), { authorized: false, code: 401 });
    assert.equal((await run(createAppToken(user))).authorized, true);
    const wrongAlgorithm = jwt.sign({ userId: 'owner', authVersion: 1 }, process.env.JWT_SECRET, { algorithm: 'HS384' });
    assert.equal((await run(wrongAlgorithm)).authorized, false);
});
