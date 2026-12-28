import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

// Import this before anything that reads process.env.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
