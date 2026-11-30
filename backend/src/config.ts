import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const port = Number(process.env['PORT'] ?? '5000');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`PORT must be an integer between 1 and 65535, got "${process.env['PORT']}"`);
}

export const config = { port, databaseUrl: required('DATABASE_URL') };
