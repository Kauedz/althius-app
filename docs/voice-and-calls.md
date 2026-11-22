# Voice and calls

Talk to your bots instead of typing, have them read replies aloud, or call them.

## Voices with no key

A deployment can run its own voice server, which gives every bot three Brazilian Portuguese voices
(Dora, Alex and Santa) and turns speech into text with punctuation, with no key and no per-use cost.
It is open source: Kokoro for the voices and Whisper for dictation. Those three are every Brazilian
Portuguese voice Kokoro ships; more would need another engine on the same server (for example Piper's
`pt_BR` voices), which it does not run today.

```bash
docker compose -f infra/compose/docker-compose.voice.yml up -d --build
```

Set `VOICE_SERVER_URL` to the address the API reaches it at, for example `http://127.0.0.1:8890`
(`pnpm dev` sets it for you once the image has been built). **Althius** then appears first under
**Settings → Voice** and is the voice until someone picks another. The first start downloads the models,
about 600 MB, into the `voice-models` volume.

Speaking runs on the server's processor: a 10-second reply takes about 5 seconds on a laptop, and
`VOICE_MAX_PARALLEL` (default 2) sets how many requests run at once. The voice server uses
[espeak-ng](https://github.com/espeak-ng/espeak-ng) (GPL v3) inside its container.

### Dictation only, on a small server

To get the microphone working on a small server without the speaking voice, run the same server
with a smaller dictation model and load only that one:

```
VOICE_SERVER_URL=http://voice:8890
VOICE_WHISPER_SIZE=base   # tiny, base or small; smaller needs less memory and answers sooner
VOICE_PRELOAD=stt         # 1 loads both models at start, stt only dictation, 0 each on first use
VOICE_MAX_PARALLEL=1
```

The speaking model then never loads unless someone asks for it. `base` needs roughly 400 MB of
memory; `small` is more accurate in Portuguese and needs about twice that.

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
- **Self-hosted** uses your own OpenAI-compatible speech server, such as Kokoro or Whisper. Enter its
  **Server URL**.
- **macOS** uses the voices installed on the Mac running your server, with no key. It appears only
  when the server runs on a Mac.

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

- The bot starts speaking at the first whole sentence of its reply, while it is still writing the
  rest, and your turn ends after a short pause (0.8 s) instead of dictation's longer one.
- **Settings** in the call sets the **Speech speed** (0.75× to 2×). Each user keeps their own speed
  in that browser, and it also applies to **Speak this reply**.
- Start talking while the bot speaks and it stops at once, drops the rest of that reply and listens to
  you. The microphone runs with echo cancellation, and the bot's own voice is measured at the start of
  each reply, so it does not cut itself off. This works where dictation records for the voice server;
  where the browser recognizes speech itself, the bot stops once your words are recognized.
- With the deployment's own voice server, what you say shows on screen while you talk and is replaced
  by the final text when you stop. A hosted provider charges for each transcription, so there the
  text shows once you stop.

Bots can call you too: ask "call me at 5 to go over the day", or a bot may call when you've missed
the same reminder several times. You'll see that the bot is calling you; answer or **Decline**. A
missed call shows **Call back** in the chat.

## On mobile

The mobile app uses your phone's own speech recognition and voices for calls. Pick a
**Device voice** in a bot's settings. On Android, a call keeps going with the screen off.
