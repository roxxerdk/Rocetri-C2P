export default () => ({
  port: parseInt(process.env.PORT ?? '3000', 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongodb: {
    uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/c2p',
  },
  anthropic: {
    apiKey: (process.env.ANTHROPIC_API_KEY || '').trim(),
    model: process.env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-20241022',
    workspaceId: (process.env.ANTHROPIC_WORKSPACE_ID || '').trim(),
  },
});
