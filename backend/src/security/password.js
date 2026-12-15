import argon2 from 'argon2';

export async function createPasswordService(options) {
  const params = {
    type: argon2.argon2id,
    memoryCost: options.memoryCost,
    timeCost: options.timeCost,
    parallelism: options.parallelism,
    hashLength: options.hashLength,
  };
  const dummyHash = await argon2.hash('valor-ficticio-de-tempo-constante', params);

  return {
    async hash(password) {
      return argon2.hash(password, params);
    },
    async verify(password, hash) {
      try {
        return await argon2.verify(hash, password);
      } catch {
        return false;
      }
    },
    async verifyDummy(password) {
      await this.verify(password, dummyHash);
      return false;
    },
    needsRehash(hash) {
      return argon2.needsRehash(hash, params);
    },
  };
}
