export const env = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || "marco-dev-secret",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "12h",
  demoUser: process.env.DEMO_USER || "admin",
  demoPassword: process.env.DEMO_PASSWORD || "marco",
  db: {
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "123456",
    database: process.env.DB_NAME || "ai_amr",
  },
  heartbeatTimeoutMs: Number(process.env.HEARTBEAT_TIMEOUT_MS || 8000),
};
