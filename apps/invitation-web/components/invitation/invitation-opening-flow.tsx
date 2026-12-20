"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ClosedEnvelopeCover, InvitationHero } from "./invitation-cover";
import { createSoundtrackPlayback } from "../../../../packages/shared-types/src/soundtrack-playback";
import { InvitationStickyRsvpAction } from "./invitation-rsvp-action";
import {
  InvitationContentVisible,
  RsvpHeroActionUpdate,
  type RsvpHeroAction,
} from "./invitation-opening-context";
import {
  invitationMotion,
  invitationMotionStyle,
} from "../../src/presentation/invitation-motion";
import {
  INITIAL_INVITATION_STAGE,
  nextInvitationStage,
  type InvitationStage,
} from "./invitation-opening-state";

const subscribeHydration = () => () => {};
const hydratedSnapshot = () => true;
const serverSnapshot = () => false;

export function InvitationOpeningFlow({
  children,
  soundtrack,
  rsvpRequired,
}: {
  children: ReactNode;
  soundtrack?: { src: string; volume: number };
  rsvpRequired: boolean;
}) {
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    hydratedSnapshot,
    serverSnapshot,
  );
  const [stage, setStage] = useState<InvitationStage>(INITIAL_INVITATION_STAGE);
  const stageRef = useRef<InvitationStage>(INITIAL_INVITATION_STAGE);
  const contentRef = useRef<HTMLDivElement>(null);
  const soundtrackRef = useRef<HTMLAudioElement>(null);
  const musicChoiceRef = useRef<HTMLDialogElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const playbackRef = useRef<ReturnType<
    typeof createSoundtrackPlayback
  > | null>(null);
  const pendingPlayback = useRef<Promise<void> | null>(null);
  const playbackStarted = useRef(false);
  const resumeMusicOnShow = useRef(false);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const [heroFallback, setHeroFallback] = useState(false);
  const preparedRef = useRef(false);
  const heroReadyRef = useRef(false);
  const fontsReadyRef = useRef(false);
  const mountedRef = useRef(false);
  const preparationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [reduced, setReduced] = useState(false);
  const [rsvpHeroAction, setRsvpHeroAction] = useState<RsvpHeroAction>("rsvp");

  const finishPreparation = useCallback(() => {
    if (!mountedRef.current || preparedRef.current) return;
    preparedRef.current = true;
    if (preparationTimer.current !== null)
      clearTimeout(preparationTimer.current);
    preparationTimer.current = null;
    setPrepared(true);
  }, []);

  const coverReady = useCallback(() => {
    heroReadyRef.current = true;
    if (fontsReadyRef.current) finishPreparation();
  }, [finishPreparation]);

  useEffect(() => {
    let active = true;
    mountedRef.current = true;
    // Only the initial photo and fonts gate opening. Lower images remain lazy.
    preparationTimer.current = setTimeout(() => {
      if (!heroReadyRef.current) setHeroFallback(true);
      finishPreparation();
    }, invitationMotion.imageWait);
    const fontsSettled = () => {
      if (!active) return;
      fontsReadyRef.current = true;
      if (heroReadyRef.current) finishPreparation();
    };
    void Promise.resolve(document.fonts?.ready).then(
      fontsSettled,
      fontsSettled,
    );
    return () => {
      active = false;
      mountedRef.current = false;
      if (preparationTimer.current !== null)
        clearTimeout(preparationTimer.current);
      preparationTimer.current = null;
      if (openingTimer.current !== null) clearTimeout(openingTimer.current);
      openingTimer.current = null;
    };
  }, [finishPreparation]);

  const finishOpening = useCallback(() => {
    if (!mountedRef.current || stageRef.current !== "opening") return;
    if (openingTimer.current !== null) clearTimeout(openingTimer.current);
    openingTimer.current = null;
    stageRef.current = nextInvitationStage(stageRef.current);
    setStage(stageRef.current);
  }, []);

  // A silent track is treated as no soundtrack: no prompt, no toggle.
  const music = soundtrack?.volume ? soundtrack : undefined;
  const volume = music?.volume;
  const playSoundtrack = useCallback(() => {
    const audio = soundtrackRef.current;
    if (
      !audio ||
      volume === undefined ||
      document.hidden ||
      pendingPlayback.current
    )
      return;
    const playback = (playbackRef.current ??= createSoundtrackPlayback(audio));
    playback.setVolume(volume);
    playbackStarted.current = false;
    const pending = playback.play().then(
      () => {
        playbackStarted.current = !audio.paused;
        setMusicPlaying(playbackStarted.current);
      },
      () => setMusicPlaying(false),
    );
    pendingPlayback.current = pending;
    void pending.then(() => {
      if (pendingPlayback.current === pending) pendingPlayback.current = null;
    });
  }, [volume]);

  useEffect(() => {
    if (volume === undefined) return;

    function onVisibilityChange() {
      const audio = soundtrackRef.current;
      if (!audio) return;
      if (document.hidden) {
        if (!audio.paused) {
          // A pending play() can already report paused=false while buffering.
          resumeMusicOnShow.current = playbackStarted.current;
          audio.pause();
        }
        return;
      }
      if (!resumeMusicOnShow.current) return;

      function resumeIfVisible() {
        if (document.hidden || !resumeMusicOnShow.current) return;
        resumeMusicOnShow.current = false;
        playSoundtrack();
      }

      // Let a play interrupted by pause settle before trying to resume it.
      if (pendingPlayback.current)
        void pendingPlayback.current.then(resumeIfVisible);
      else resumeIfVisible();
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      resumeMusicOnShow.current = false;
    };
  }, [playSoundtrack, volume]);

  useEffect(
    () => () => {
      playbackRef.current?.close();
      playbackRef.current = null;
      pendingPlayback.current = null;
    },
    [],
  );

  const advance = useCallback(
    (withMusic: boolean) => {
      if (!hydrated || !preparedRef.current || stageRef.current !== "closed")
        return;
      // A synchronous guard also rejects activations in the same React batch.
      stageRef.current = reduced
        ? "content"
        : nextInvitationStage(stageRef.current);
      setStage(stageRef.current);
      if (!reduced) {
        openingTimer.current = setTimeout(
          finishOpening,
          invitationMotion.fold +
            invitationMotion.stagger +
            invitationMotion.fallbackGrace,
        );
      }
      // Start during the tap, independently of the photo and fold transitions.
      if (withMusic) playSoundtrack();
    },
    [finishOpening, hydrated, playSoundtrack, reduced],
  );

  const chooseMusic = (withMusic: boolean) => {
    musicChoiceRef.current?.close();
    advance(withMusic);
  };

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => {
      const shouldReduce = preference.matches;
      setReduced(shouldReduce);
      if (shouldReduce) finishOpening();
    };
    onChange();
    preference.addEventListener("change", onChange);
    return () => preference.removeEventListener("change", onChange);
  }, [finishOpening]);

  useEffect(() => {
    if (reduced) finishOpening();
  }, [reduced, finishOpening]);

  useEffect(() => {
    if (stage !== "content") return;
    window.scrollTo(0, 0);
    contentRef.current?.focus({ preventScroll: true });
  }, [stage]);

  useEffect(() => {
    if (
      stage !== "content" ||
      typeof window.IntersectionObserver !== "function"
    )
      return;
    const sections = Array.from(
      contentRef.current?.querySelectorAll("[data-invitation-reveal]") ?? [],
    );
    let observer: IntersectionObserver | undefined;
    try {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add("invitation-revealed");
            observer?.unobserve(entry.target);
          }
        },
        { threshold: 0.12, rootMargin: "0px 0px -24px 0px" },
      );
      sections.forEach((section) => {
        if (reduced) section.classList.add("invitation-revealed");
        else section.classList.add("invitation-reveal-ready");
        observer?.observe(section);
      });
    } catch {
      sections.forEach((section) =>
        section.classList.add("invitation-revealed"),
      );
    }
    return () => {
      observer?.disconnect();
      sections.forEach((section) =>
        section.classList.remove("invitation-reveal-ready"),
      );
    };
  }, [stage, reduced]);

  const concealed = stage !== "content";
  return (
    <div className="invitation-viewport">
      <div
        className="invitation-opening-flow"
        data-stage={stage}
        data-motion={reduced ? "reduced" : "full"}
        style={invitationMotionStyle}
      >
        <div
          ref={contentRef}
          tabIndex={-1}
          className="invitation-opening-content"
          inert={concealed}
          aria-hidden={concealed || undefined}
        >
          <InvitationHero onReady={coverReady} fallback={heroFallback} />
          {rsvpRequired && !concealed && (
            <InvitationStickyRsvpAction
              action={rsvpHeroAction}
              content={contentRef}
            />
          )}
          {music && !concealed && (
            <button
              type="button"
              className="invitation-music-toggle"
              aria-label={musicPlaying ? "Matikan musik" : "Nyalakan musik"}
              title={musicPlaying ? "Matikan musik" : "Nyalakan musik"}
              onClick={() => {
                const audio = soundtrackRef.current;
                resumeMusicOnShow.current = false;
                if (audio && !audio.paused) audio.pause();
                else playSoundtrack();
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                {musicPlaying ? (
                  <path d="M15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12" />
                ) : (
                  <path d="m16 10 4 4m0-4-4 4" />
                )}
              </svg>
            </button>
          )}
          <InvitationContentVisible value={!concealed}>
            <RsvpHeroActionUpdate value={setRsvpHeroAction}>
              {children}
            </RsvpHeroActionUpdate>
          </InvitationContentVisible>
        </div>
        {music && (
          <dialog
            ref={musicChoiceRef}
            className="invitation-music-choice"
            aria-labelledby="invitation-music-choice-title"
            onClose={() => {
              // Escape or Back dismisses without opening; return to the envelope.
              if (stageRef.current === "closed")
                coverRef.current?.querySelector("button")?.focus();
            }}
          >
            <h2 id="invitation-music-choice-title">
              Undangan ini dilengkapi musik
            </h2>
            <div className="invitation-music-choice-actions">
              <button type="button" onClick={() => chooseMusic(true)}>
                Putar musik
              </button>
              <button type="button" onClick={() => chooseMusic(false)}>
                Lanjut tanpa musik
              </button>
            </div>
          </dialog>
        )}
        {music && (
          <audio
            ref={soundtrackRef}
            src={music.src}
            preload="none"
            loop
            // Media keys / lock-screen controls can resume playback outside our button.
            onPlaying={() => {
              playbackStarted.current = true;
              setMusicPlaying(true);
            }}
            onPause={() => setMusicPlaying(false)}
            onError={() => setMusicPlaying(false)}
          />
        )}
        {concealed && (
          <div ref={coverRef} className="invitation-cover-stack">
            <ClosedEnvelopeCover
              onOpen={() =>
                music ? musicChoiceRef.current?.showModal() : advance(false)
              }
              opening={stage === "opening"}
              preparing={!prepared}
              ready={hydrated && prepared}
              onOpeningComplete={finishOpening}
            />
          </div>
        )}
      </div>
    </div>
  );
}
