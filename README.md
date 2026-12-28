# Vok.AI

**An AI assistant that phones your leads, asks your questions, and tells you who is worth calling back.**

[**Try the live demo**](https://vok-ai-tawny.vercel.app): click **Try the demo**. No sign-up, no phone needed.
The first load can take about a minute, because the free server sleeps when idle.

Built by [Sandeep Mehta](https://github.com/sandeepmehta08)

## The problem

Sales teams get more enquiries than they can call. Every lead gets the same first few questions, many calls go unanswered, and good leads wait in the same queue as poor ones.

That first call is repetitive and follows a script, which makes it a good job for an AI. Deciding what to offer and closing the sale stay with people.

## Who it is for

Small sales teams that qualify leads by phone. The example used throughout is a **personal loan enquiry in India**, but the questions can be changed for any product.

| They need to | Vok.AI gives them |
|---|---|
| Ask every lead the same questions | A reusable question list, called a module |
| Know who to call first | A **YES**, **NO** or **MAYBE** verdict with a reason |
| Trust the verdict | The full transcript and each answer |
| See how a campaign is going | A dashboard from first call to qualified lead |

## How it works for the user

1. **Create a module.** Write the questions to ask.
2. **Add contacts.** Type one in or upload a CSV, then choose a language and voice.
3. **Watch the call.** The transcript appears live.
4. **Act on the result.** Read the verdict, reason and answers, then call back the right people.

## Product decisions

| Decision | Why | Trade-off |
|---|---|---|
| Demo without sign-up | Visitors see the value before giving any details | Demo data is deleted after 24 hours |
| Simulated calls with scripted customers | Anyone can try the full flow with no phone and no call cost | They show the experience, not the AI's real accuracy |
| Three verdicts, not two | Unsure leads need a follow-up, not a rejection | Someone still has to review each MAYBE |
| A reason and transcript with every verdict | People can check the AI before acting on it | More to read per lead |
| The AI says it is an AI and is told never to promise an approval | Honest with customers, and safer for loans | Some people may hang up sooner |
| Real calls only for approved accounts online | Every call costs money and reaches a real person | New users cannot place real calls themselves |

## Measuring success

**Goal:** more qualified leads for each hour the sales team spends calling.

| Metric | Question it answers | Status |
|---|---|---|
| Completion rate | Do people stay until the end of the call? | On the dashboard |
| Qualified rate | How many leads are worth a call back? | On the dashboard |
| Leads not reached | How many need another try? | On the dashboard |
| Verdict accuracy | Does a person agree with the AI? | Not tracked yet |
| Cost per qualified lead | Is it cheaper than calling by hand? | Not tracked yet |

There are no real-customer results yet. The numbers in the demo are sample data.

## Current status

| Feature | Status |
|---|---|
| Demo, modules, simulated calls, dashboard | Live |
| Google sign-in | Limited to invited test users |
| Real calls on a Twilio trial | Working, to verified numbers only |
| Real calls with live audio on a paid Twilio account | Built, not yet tested on a real call |

**Known limits**

- Real calls support Indian mobile numbers only.
- Twilio trial calls have short pauses and allow about 7 customer replies.
- Live-audio calls in Hindi need a Google Text-to-Speech key.
- Contacts are called one at a time, with no automatic retries.
- Live calls run on a single server.

## Roadmap

| Priority | Next step | Why |
|---|---|---|
| **Now** | Daily call limit per person | Controls cost before more people get access |
| **Now** | Record consent and check Do Not Disturb | Needed before calling real customers in India |
| **Next** | Let people correct a verdict | Shows how accurate the AI is |
| **Next** | Retry unanswered calls | Reaches more leads from the same list |
| **Later** | Send qualified leads to a CRM | Fits how sales teams already work |
| **Later** | Call queue across several servers | Supports larger campaigns |

## Under the hood

```mermaid
graph LR
  Website[Website: React] -->|REST| Backend[Backend: Node.js]
  Backend -->|live transcript| Website
  Backend --> DB[(MongoDB)]
  Backend <-->|live audio| Twilio[Twilio: phone line]
  Backend --> Deepgram[Deepgram: hears and speaks]
  Backend --> Gemini[Gemini: decides replies and verdict]
```

The website is hosted on Vercel and the backend on Render. Twilio trial calls work turn by turn, with Twilio doing the listening and speaking.

**Safeguards**

- Google sign-ins are checked on the server.
- Requests from the phone service must carry a valid signature or a secret key for that call.
- Demo visitors can never place real calls.

## Run it locally

**You need:** [Node.js](https://nodejs.org) 20.19+ or 22.12+, Git, and a MongoDB database. The free [MongoDB Atlas](https://www.mongodb.com/atlas) plan is enough.

The demo and simulated calls need only steps 1 to 4.

### 1. Get the code

```bash
git clone https://github.com/sandeepmehta08/Vok.ai.git
cd Vok.ai
```

### 2. Set up the backend

```bash
cd backend
npm install
cp env.example .env
```

Open `backend/.env` and set these two values:

| Setting | Value |
|---|---|
| `MONGODB_URI` | Your MongoDB connection string |
| `JWT_SECRET` | A long random text that you keep private |

To create a random `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Start the backend

```bash
npm start
```

It is ready when http://localhost:5001/api/health shows `"status":"OK"`.

### 4. Start the website

Open a second terminal in the `Vok.ai` folder:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 and click **Try the demo**.

### Optional features

| Feature | Settings to add | File |
|---|---|---|
| Google sign-in | `GOOGLE_CLIENT_ID` | `backend/.env` |
| | `VITE_GOOGLE_OAUTH_CLIENT_ID` (same value) | `frontend/.env` (create it) |
| Real phone calls | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` | `backend/.env` |
| | `GEMINI_API_KEY`, `DEEPGRAM_API_KEY`, `NGROK_AUTHTOKEN` | `backend/.env` |
| Hindi on paid Twilio accounts | `GOOGLE_TTS_API_KEY` | `backend/.env` |

- **Restart** the backend and website after changing settings.
- **Google sign-in:** add `http://localhost:5173` as an authorised JavaScript origin in Google Cloud Console.
- **Real calls:** sign in with Google, as the demo cannot place them. Only call people who have agreed to it, and check India's telecom (TRAI) rules first.
- **Hosting online:** also set the values under "Online hosting only" in `backend/env.example`.

### Useful commands

| Command | Folder | What it does |
|---|---|---|
| `npm test` | `backend` | Runs the backend tests |
| `npm run check-keys` | `backend` | Checks the keys for real calls |
| `npm run lint` | `frontend` | Checks the website code |
| `npm run build` | `frontend` | Builds the website for hosting |
