import argon2 from 'argon2';

// Password: argon2id con costo alto (64 MiB, 3 passaggi). Nessuna dipendenza dall'ambiente,
// così lo usano sia l'API sia lo script di seed.
const ARGON2_OPTIONS = { type: argon2.argon2id, memoryCost: 2 ** 16, timeCost: 3, parallelism: 1 } as const;
export const hashPassword = (pw: string) => argon2.hash(pw, ARGON2_OPTIONS);
export const verifyPassword = (hash: string, pw: string) => argon2.verify(hash, pw);
