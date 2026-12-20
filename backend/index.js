import 'dotenv/config';
import { createSignalingServer } from './server.js';

const PORT = Number(process.env.PORT) || 3000;

const { httpServer } = createSignalingServer();

httpServer.listen(PORT, () => console.log(`Listening on ${PORT}`));
