import { config } from './config.js';
import { createDatabase } from './db.js';
import { createApp } from './app.js';

const db = createDatabase(config.dbPath);
const app = createApp(db);

app.listen(config.port, () => {
  console.log(`[server] Study Routine & Growth Tracker API running at http://localhost:${config.port}`);
  console.log(`[server] SQLite database: ${config.dbPath}`);
});
