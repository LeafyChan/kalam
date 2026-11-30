// Each turn posts one utterance over the existing Float32/16 kHz socket.
// In hands-free mode, pause capture while transcribing or reading feedback.
export function microphone({ onTranscript, onError, onState, isSpeaking }) {
  let active = null;
  function close() {
    const s = active;
    active = null;
    if (s) {
      clearTimeout(s.timeout);
      s.stream?.getTracks().forEach(track => track.stop());
      s.processor?.disconnect();
      s.source?.disconnect();
      s.ctx?.close().catch(() => {});
      s.ws?.close();
    }
    onState(false, "Or hold Space to talk.");
  }
  function fail(message) { close(); onError(message); }
  function send(s) {
    if (!s.chunks.length || s.ws?.readyState !== WebSocket.OPEN) {
      if (!s.continuous) close();
      return;
    }
    s.waiting = true;
    for (const chunk of s.chunks) s.ws.send(chunk);
    s.ws.send("end");
    s.timeout = setTimeout(() => {
      if (active === s) fail("Speech recognition timed out. Start a new session or type your command.");
    }, 120000);
    s.chunks = []; s.silence = 0; s.talking = false;
    onState(s.continuous, "Transcribing…");
  }
  async function start(continuous) {
    if (active) return;
    const s = { continuous, chunks: [], silence: 0, waiting: false, talking: false };
    active = s;
    onState(continuous, "Opening microphone…");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
      if (active !== s) { stream.getTracks().forEach(track => track.stop()); return; }
      s.stream = stream;
      s.ctx = new AudioContext({ sampleRate: 16000 });
      await s.ctx.resume();
      if (active !== s) return;
      s.ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
      s.ws.onclose = () => { if (active === s) fail("Speech connection closed. Start a new session or type a command."); };
      s.ws.onopen = () => {
        if (active !== s) return;
        onState(continuous, "Listening…");
        s.source = s.ctx.createMediaStreamSource(stream);
        s.processor = s.ctx.createScriptProcessor(2048, 1, 1);
        s.processor.onaudioprocess = e => {
          if (active !== s || s.waiting || s.ws.readyState !== WebSocket.OPEN) return;
          if (continuous && isSpeaking()) { s.chunks = []; s.talking = false; s.silence = 0; return; }
          const samples = new Float32Array(e.inputBuffer.getChannelData(0));
          s.chunks.push(samples);
          if (continuous) {
            const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
            if (rms > 0.012) { s.talking = true; s.silence = 0; }
            else if (s.talking) s.silence++;
            else if (s.chunks.length > 3) s.chunks.shift();
          }
          if (s.silence >= 8 || s.chunks.length >= 460) send(s);
        };
        s.source.connect(s.processor); s.processor.connect(s.ctx.destination);
      };
      s.ws.onmessage = async event => {
        if (active !== s) return;
        clearTimeout(s.timeout);
        const reply = JSON.parse(event.data);
        if (reply.transcript) await onTranscript(reply.transcript);
        else onError(reply.error === "too short" ? "I did not hear a command." : reply.error || "Please repeat the command.");
        if (active !== s) return;
        if (!continuous) { close(); return; }
        s.waiting = false;
        onState(true, "Listening…");
      };
    } catch (error) {
      if (active === s) fail("Could not open the microphone. Check microphone access or type a command.");
    }
  }
  return {
    toggle() { if (active) close(); else start(true); },
    press() { if (!active) start(false); },
    release() { if (active && !active.continuous && !active.waiting) send(active); },
    close,
  };
}
