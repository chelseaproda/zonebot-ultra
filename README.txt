ZoneBot Ultra — Full Stack (Gemini)

Server: Express + Gemini + JSON storage (no native deps).
Client: Modern UI (sidebar, history, settings), login optional, image preview, PDF generator.

Local server:
  cd server
  copy .env.example .env   # Windows
  # edit .env (GEMINI_API_KEY, JWT_SECRET, PORT)
  npm install
  npm start

Local client:
  cd client
  npx serve

Render (server):
  Root Directory: server
  Build Command: npm install
  Start Command: npm start
  Env: GEMINI_API_KEY, JWT_SECRET, PORT=10000

Netlify (client):
  Publish directory: client
  Build command: (empty)
