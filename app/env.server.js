// Loads private settings from .env during development. Hosting providers set
// real environment variables instead, and those always win.
try {
  process.loadEnvFile();
} catch {
  // No .env file, which is normal in production.
}
