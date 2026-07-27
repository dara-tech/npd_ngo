import mysql from "mysql2/promise";

const globalForDb = global as unknown as { mysqlPool: mysql.Pool };

let pool: mysql.Pool;

if (globalForDb.mysqlPool) {
  pool = globalForDb.mysqlPool;
} else {
  pool = mysql.createPool(process.env.DATABASE_URL as string);
}

if (process.env.NODE_ENV !== "production") {
  globalForDb.mysqlPool = pool;
}

export const db = pool;
