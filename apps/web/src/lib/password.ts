// Stessa regola dell'API (apps/api/src/lib/validators.ts, PASSWORD_MIN_LENGTH): un test lato API
// verifica che i due valori coincidano. Il controllo vero resta sempre lato server.
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_HINT = `Almeno ${PASSWORD_MIN_LENGTH} caratteri. Comunicala di persona, non via email.`;
