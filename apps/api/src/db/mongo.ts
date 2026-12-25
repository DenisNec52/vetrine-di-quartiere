import mongoose from 'mongoose';

// Difesa in profondità contro NoSQL injection: oltre a Zod e al middleware che rifiuta chiavi "$"/".",
// Mongoose avvolge in $eq eventuali oggetti-operatore nei filtri e ignora i campi non previsti dallo schema.
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);
mongoose.set('strict', 'throw');

export async function connectDb(uri: string, dbName: string) {
  await mongoose.connect(uri, {
    dbName,
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 10,
    autoIndex: true, // pochi indici e piccoli: crearli all'avvio garantisce gli unique (slug, email)
  });
  await mongoose.connection.syncIndexes();
}

export async function disconnectDb() {
  await mongoose.disconnect();
}

export const dbReady = () => mongoose.connection.readyState === 1;
