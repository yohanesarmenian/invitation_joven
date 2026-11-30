// iOS does not reliably apply HTMLMediaElement.volume. Set gain on the same
// media stream when Web Audio is available, without fetching or decoding twice.
export function createSoundtrackPlayback(audio: HTMLAudioElement) {
  let context: AudioContext | undefined;
  let gain: GainNode | undefined;

  try {
    context = new AudioContext();
    gain = context.createGain();
    gain.connect(context.destination);
    context.createMediaElementSource(audio).connect(gain);
  } catch {
    void context?.close().catch(() => {});
    context = undefined;
    gain = undefined;
  }

  return {
    setVolume(percent: number) {
      const level = percent / 100;
      if (gain && context) {
        gain.gain.setValueAtTime(level, context.currentTime);
      } else {
        audio.volume = level;
      }
      audio.muted = level === 0;
    },
    async play() {
      // Both calls must start directly inside the user's activation.
      try {
        await Promise.all([context?.resume(), audio.play()]);
        if (context && context.state !== "running")
          throw new Error("Audio context unavailable");
      } catch (error) {
        audio.pause();
        throw error;
      }
    },
    close() {
      audio.pause();
      void context?.close().catch(() => {});
    },
  };
}
