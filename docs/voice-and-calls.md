# Voice and calls

Talk to your bots instead of typing, have them read replies aloud, or call them.

## Voices with no key

A deployment can run its own voice server, which gives every bot seven Brazilian Portuguese voices
— **Kokoro** (Dora, Alex and Santa) and **Piper** (Faber, Cadu, Jeff and Edresson) — and turns speech
into text with punctuation via **Whisper** (`int8` quantized), with no key and no per-use cost. Every
model file is downloaded with SHA-256 checksum verification into the `voice-models` volume.

```bash
docker compose -f infra/compose/docker-compose.voice.yml up -d --build
```

Set `VOICE_SERVER_URL` to the address the API reaches it at, for example `http://127.0.0.1:8890`
(`pnpm dev` sets it for you once the image has been built). **Althius** then appears first under
**Settings → Voice** and is the voice until someone picks another; all Kokoro and Piper voices appear
together in the voice selector with audio previews. The first start downloads the Kokoro and Whisper
models (about 600 MB) into `voice-models`, and each Piper voice (~60 MB) downloads on first use with
its verified checksum.

Speaking runs on the server's processor: a 10-second reply takes about 5 seconds on a laptop with
Kokoro (Piper is typically faster on CPU), and `VOICE_MAX_PARALLEL` (default 2) sets how many requests
run at once. The voice server uses [espeak-ng](https://github.com/espeak-ng/espeak-ng) (GPL v3) inside
its container.

### Dictation only, or faster transcription on CPU

To get faster transcription (or run on a small server without loading the speaking model), set
`VOICE_WHISPER_SIZE=base` (which runs Whisper in `int8` mode and responds noticeably faster than
`small`, with a small trade-off in Portuguese accuracy):

```
VOICE_SERVER_URL=http://voice:8890
VOICE_WHISPER_SIZE=base   # tiny, base or small; smaller needs less memory and answers sooner
VOICE_PRELOAD=stt         # 1 loads Kokoro + Whisper at start, stt only dictation, 0 each on first use
VOICE_MAX_PARALLEL=1
```

The speaking model then never loads unless someone asks for it. `base` needs roughly 400 MB of
memory; `small` is more accurate in Brazilian Portuguese and needs about twice that.

On the production Compose stack the API sits on the internal `app` network, so add the overlay that
puts the voice server there too (`scripts/deploy-vps.sh` does this by itself when `.env` has
`VOICE_SERVER_URL=http://voice…`):

```
docker compose --env-file .env \
  -f infra/compose/docker-compose.prod.yml \
  -f infra/compose/docker-compose.voice.yml \
  -f infra/compose/docker-compose.voice-prod.yml up -d --build --no-deps voice
```

## Set up a voice provider

Open **Settings → Voice**, pick a **Provider** and add its **API key**:

- **ElevenLabs**, **OpenAI** and **Fish Audio** can speak and transcribe.
- **Cartesia** speaks only.
- **Self-hosted** uses your own OpenAI-compatible speech server, such as Kokoro, Piper, or Whisper. Enter its
  **Server URL**.
- **macOS** uses the voices installed on the Mac running your server, with no key. It appears only
  when the server runs on a Mac.

For the most natural voices and lowest latency on live calls, **ElevenLabs** (using **Flash v2.5**,
`eleven_flash_v2_5`) and **Cartesia** are the recommended paid options already supported in
**Settings → Voice**; both are billed per use directly by their respective providers and stay off
unless you add your own key.

Then choose a **Voice**: each one you pick says a short line in its own voice, and **Hear a sample**
plays a longer one. **Speech model** and
**Transcription model** let you pick the provider's models.

Voice settings apply to every [space](./spaces.md). A space can customize them in its settings.

## Talk instead of typing

Hold the microphone in the composer and speak; release to send. Slide up to lock recording so you
don't have to keep holding.

## Hear replies

- To hear one reply, choose **Speak this reply** on the message.
- To hear every reply from a bot, open its settings, expand **Advanced**, and turn on
  **Read replies aloud**. The **Voice** next to it overrides your default voice for that bot.

## Call a bot

Choose **Call** at the top of the chat to talk with the bot in real time. During a call you can
**Mute**, open the **Transcript**, minimize the call and keep using the app, or **Hang up**. The
transcript stays in the chat afterwards.

- **Settings** in the call sets the **Speech speed** (0.75× to 2×). Each user keeps their own speed
  in that browser, and it also applies to **Speak this reply**.
- Replies stream **sentence by sentence**: as soon as the bot finishes a sentence, it starts speaking
  while the next sentence is synthesized in the background.
- Start talking while the bot speaks and it stops at once, drops the rest of the queued sentences,
  cancels the active reply if it is still running, and listens to you. The microphone runs with echo
  cancellation, and the bot's own voice is measured at the start of each reply, so it does not cut
  itself off. This works where dictation records for the voice server; where the browser recognizes
  speech itself, the bot stops once your words are recognized.
- **Call model**: open **Settings → Models → Call model** to choose a fast model for voice calls (per
  account or per space). Call replies always run on your own connected provider (your own API key,
  connected subscription, or custom OpenAI-compatible server) and are billed to your own provider
  account — no platform key is needed. If you leave **Call model** empty, simple call turns fall back
  to **Fast replies**, then automatically pick a fast-tier model on the provider you already connected,
  and finally the bot's main model with minimal thinking.
- **Fast call routing**: when the deployment runs self-hosted Laya (`ALTHIUS_LAYA_URL`,
  `CALL_ROUTER=laya`), each spoken turn is classified as a quick reply (answered directly by the call
  model in 1–3 spoken sentences without heavy tools) or an action (handled by the full bot with tools
  while speaking a brief hold line). If Laya is unavailable, times out, or abstains, routing falls back
  to local rules (`CALL_ROUTER=rules`).
- With the deployment's own voice server, what you say shows on screen while you talk and is replaced
  by the final text when you stop. A hosted provider charges for each transcription, so there the
  text shows once you stop.

Bots can call you too: ask "call me at 5 to go over the day", or a bot may call when you've missed
the same reminder several times. You'll see that the bot is calling you; answer or **Decline**. A
missed call shows **Call back** in the chat.

## On mobile

The mobile app uses your phone's own speech recognition and voices for calls. Pick a
**Device voice** in a bot's settings. On Android, a call keeps going with the screen off.

## Call intelligence (sales calls and voice notes)

When a sales call (`call` interaction) or bridged voice note has an audio recording — either from a
connected bridge or attached manually when logging a call on an account — the worker processes it
asynchronously:

1. **Local transcription**: audio is transcribed exclusively by the deployment's self-hosted Whisper
   server (`VOICE_SERVER_URL`). Audio is never sent to paid speech-to-text providers.
2. **Summary with your own model**: using the text model connected by the workspace in **Settings →
   Models**, the worker produces a short Portuguese summary, concrete action items mentioned in the
   recording, and a suggested account note without inventing commitments.
3. **Human review**: transcript and summary appear on the account timeline and interaction card.
   Accepting the suggested note saves it as an `AccountNote` (with options to edit or discard). Any
   suggested prospect follow-up is placed as a draft in **Approvals** and is never sent
   automatically.

If no client model is connected yet, the local transcript still appears and the summary waits until
a model is configured. Processing is idempotent per interaction so re-running never duplicates notes
or transcripts.
