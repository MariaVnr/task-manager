function loadConfig(env = process.env) {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }
  return {
    databaseUrl,
    port: Number(env.PORT) || 3000,
    gitSha: env.GIT_SHA || 'unknown',
    cookieOptions: { secure: env.NODE_ENV === 'production' },
  };
}

module.exports = { loadConfig };
