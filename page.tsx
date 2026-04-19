"use client";
import React, { useRef, useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
// ─── Types ────────────────────────────────────────────────────────────────────
type TerminalStatus =
  | "STANDBY"
  | "LISTENING"
  | "PROCESSING"
  | "TRANSMITTING"
  | "TERMINATED"
  | "EXPIRED";
interface Message {
  role: "user" | "oracle";
  text: string;
}
interface TransmissionTerminalProps {
  isOpen: boolean;
  onClose: () => void;
}
// ─── Constants ────────────────────────────────────────────────────────────────
const SESSION_KEY = "aurora_session_remaining";
const SESSION_DURATION = 180;
const WARNING_THRESHOLD = 10;
const RING_SEGMENTS = 64;
const SVG_SIZE = 160;
const CENTER = SVG_SIZE / 2;
const INNER_R = 50;
const BASE_EXT = 2;
const MAX_EXT = 20;
const GOLD = "#C5A059";
const GOLD_BRIGHT = "#E8C875";
const GOLD_DIM = "rgba(197, 160, 89, 0.12)";
const GOLD_GLOW = "rgba(197, 160, 89, 0.35)";
const BRONZE = "#6B5B3E";
const BRONZE_DIM = "rgba(107, 91, 62, 0.2)";
const OBSIDIAN = "rgba(6, 6, 12, 0.55)";
const STATUS_LABELS: Record<TerminalStatus, string> = {
  STANDBY: "SIGNAL_DORMANT",
  LISTENING: "RECEIVING_BIOSTREAM...",
  PROCESSING: "NEURAL_DECODE_IN_PROGRESS...",
  TRANSMITTING: "AURORA_TRANSMITTING",
  TERMINATED: "COMM_LINK_SEVERED",
  EXPIRED: "SESSION_EXPIRED",
};
const HANDSHAKE =
  "Transmission established. Biometric scan incomplete. Identify yourself for the record.";
// ─── Helpers ──────────────────────────────────────────────────────────────────
const pad2 = (n: number) => String(Math.max(0, n)).padStart(2, "0");
const formatTime = (s: number) => `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
// ─── Framer Motion Variants ───────────────────────────────────────────────────
const backdropV = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.35 } },
  exit: { opacity: 0, transition: { duration: 0.2, delay: 0.1 } },
};
const terminalV = {
  hidden: {
    opacity: 0,
    x: "-50%", // Anchor to center horizontally
    y: "-40%", // Start slightly higher for a "floating down" effect
    clipPath: "inset(46% 18% 46% 18%)",
    filter: "brightness(3.5) saturate(0)",
    scale: 0.88,
  },
  visible: {
    opacity: 1,
    x: "-50%", // Stay centered horizontally
    y: "-50%", // Stay centered vertically
    clipPath: "inset(0% 0% 0% 0%)",
    filter: "brightness(1) saturate(1)",
    scale: 1,
    transition: {
      duration: 0.6,
      ease: [0.16, 1, 0.3, 1],
      clipPath: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
      filter: { duration: 0.75 },
      scale: { duration: 0.55, ease: [0.16, 1, 0.3, 1] },
    },
  },
  exit: {
    opacity: 0,
    x: "-50%",
    y: "-46%",
    clipPath: "inset(46% 18% 46% 18%)",
    filter: "brightness(5) saturate(0)",
    scale: 0.92,
    transition: { duration: 0.28, ease: "easeIn" },
  },
};
// ═══════════════════════════════════════════════════════════════════════════════
// COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════
const TransmissionTerminal: React.FC<TransmissionTerminalProps> = ({
  isOpen,
  onClose,
}) => {
  // ── State ────────────────────────────────────────────────────────────────
  const [status, setStatus] = useState<TerminalStatus>("STANDBY");
  const [timeLeft, setTimeLeft] = useState(SESSION_DURATION);
  const [messages, setMessages] = useState<Message[]>([]);
  const [currentTranscript, setCurrentTranscript] = useState("");
  const [waveformData, setWaveformData] = useState<number[]>(() =>
    new Array(RING_SEGMENTS).fill(0)
  );
  const [textInput, setTextInput] = useState("");
  // ── Refs ─────────────────────────────────────────────────────────────────
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const sourceConnectedRef = useRef(false);
  const recognizerRef = useRef<any>(null);
  const animFrameRef = useRef<number>(0);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const conversationRef = useRef<{ role: string; content: string }[]>([]);
  const statusRef = useRef<TerminalStatus>("STANDBY");
  const timeLeftRef = useRef(SESSION_DURATION);
  const handshakeSentRef = useRef(false);
  // ── Derived ──────────────────────────────────────────────────────────────
  const isActive =
    status === "LISTENING" ||
    status === "PROCESSING" ||
    status === "TRANSMITTING";
  const isDead = status === "TERMINATED" || status === "EXPIRED";
  const isInputDisabled =
    isDead || status === "PROCESSING" || status === "TRANSMITTING";
  const isWarning = timeLeft <= WARNING_THRESHOLD && timeLeft > 0;
  // Keep refs in sync
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    timeLeftRef.current = timeLeft;
  }, [timeLeft]);
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);
  // ── Handshake — Aurora's greeting on first open ─────────────────────────
  useEffect(() => {
    if (!isOpen || handshakeSentRef.current) return;
    const timer = setTimeout(() => {
      handshakeSentRef.current = true;
      setMessages([{ role: "oracle", text: HANDSHAKE }]);
      conversationRef.current.push({ role: "assistant", content: HANDSHAKE });
    }, 1100);
    return () => clearTimeout(timer);
  }, [isOpen]);
  // ── Session Timer ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    const saved = sessionStorage.getItem(SESSION_KEY);
    const initial = saved !== null ? parseInt(saved, 10) : SESSION_DURATION;
    if (initial <= 0) {
      setTimeLeft(0);
      setStatus("EXPIRED");
      return;
    }
    setTimeLeft(initial);
    const iv = setInterval(() => {
      setTimeLeft((prev) => {
        const next = prev - 1;
        sessionStorage.setItem(SESSION_KEY, String(Math.max(0, next)));
        if (next <= 0) {
          clearInterval(iv);
          setStatus("EXPIRED");
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [isOpen]);
  // ── 2:50 Protocol ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen || timeLeft !== WARNING_THRESHOLD) return;
    if (statusRef.current === "TERMINATED" || statusRef.current === "EXPIRED")
      return;
    try {
      const w = new Audio("/audio/warning_ge.mp3");
      w.volume = 0.85;
      w.play().catch(() => {});
    } catch {
      /* non-fatal */
    }
    if (recognizerRef.current) {
      try {
        recognizerRef.current.close();
      } catch {
        /* */
      }
      recognizerRef.current = null;
    }
    setStatus("TERMINATED");
  }, [timeLeft, isOpen]);
  // ── Waveform Ring Animation ─────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    const animate = () => {
      const bars = new Array(RING_SEGMENTS).fill(0);
      const s = statusRef.current;
      const t = Date.now() / 1000;
      if (s === "TRANSMITTING" && analyserRef.current) {
        const d = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(d);
        const step = Math.max(1, Math.floor(d.length / RING_SEGMENTS));
        for (let i = 0; i < RING_SEGMENTS; i++)
          bars[i] = d[Math.min(i * step, d.length - 1)] / 255;
      } else if (s === "LISTENING") {
        for (let i = 0; i < RING_SEGMENTS; i++)
          bars[i] =
            0.14 +
            Math.sin(t * 4.5 + i * 0.32) * 0.12 +
            Math.sin(t * 11 + i * 0.7) * 0.06 +
            Math.random() * 0.04;
      } else if (s === "PROCESSING") {
        const pos = ((t * 1.8) % 1) * RING_SEGMENTS;
        for (let i = 0; i < RING_SEGMENTS; i++)
          bars[i] = Math.max(0.025, 0.6 * Math.exp(-Math.abs(i - pos) * 0.18));
      } else if (s === "TERMINATED" || s === "EXPIRED") {
        for (let i = 0; i < RING_SEGMENTS; i++) bars[i] = 0.012;
        bars[Math.floor((t * 0.6) % RING_SEGMENTS)] = 0.12;
      } else {
        for (let i = 0; i < RING_SEGMENTS; i++)
          bars[i] =
            0.035 +
            Math.sin(t * 0.7 + i * 0.16) * 0.02 +
            Math.sin(t * 1.4 + i * 0.38) * 0.012;
      }
      setWaveformData(bars);
      animFrameRef.current = requestAnimationFrame(animate);
    };
    animFrameRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [isOpen]);
  // ── Audio Pipeline (one-time) ───────────────────────────────────────────
  const ensureAudioPipeline = useCallback(() => {
    if (sourceConnectedRef.current) return audioElRef.current!;
    const audio = new Audio();
    audio.crossOrigin = "anonymous";
    audioElRef.current = audio;
    const ctx = new (window.AudioContext ||
      (window as any).webkitAudioContext)();
    const source = ctx.createMediaElementSource(audio);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    source.connect(analyser);
    analyser.connect(ctx.destination);
    audioContextRef.current = ctx;
    analyserRef.current = analyser;
    sourceConnectedRef.current = true;
    return audio;
  }, []);
  // ── Play Audio ──────────────────────────────────────────────────────────
  const playAudio = useCallback(
    (base64Audio: string): Promise<void> =>
      new Promise((resolve) => {
        const audio = ensureAudioPipeline();
        if (audioContextRef.current?.state === "suspended")
          audioContextRef.current.resume();
        setStatus("TRANSMITTING");
        audio.src = `data:audio/mpeg;base64,${base64Audio}`;
        const done = () => {
          if (!isDead) setStatus("STANDBY");
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
      }),
    [ensureAudioPipeline, isDead]
  );
  // ── Send to Oracle ─────────────────────────────────────────────────────
  const handleUserMessage = useCallback(
    async (text: string) => {
      if (!text.trim() || isDead) return;
      setStatus("PROCESSING");
      setMessages((p) => [...p, { role: "user", text: text.trim() }]);
      conversationRef.current.push({ role: "user", content: text.trim() });
      try {
        const res = await fetch("/api/oracle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: text.trim(),
            history: conversationRef.current.slice(-12),
          }),
        });
        if (!res.ok) throw new Error(`API ${res.status}`);
        const data = await res.json();
        if (data.text) {
          conversationRef.current.push({
            role: "assistant",
            content: data.text,
          });
          setMessages((p) => [...p, { role: "oracle", text: data.text }]);
        }
        if (data.audio) {
          await playAudio(data.audio);
        } else if (
          statusRef.current !== "TERMINATED" &&
          statusRef.current !== "EXPIRED"
        ) {
          setStatus("STANDBY");
        }
      } catch (err) {
        console.error("[Aurora] request failed:", err);
        setMessages((p) => [
          ...p,
          {
            role: "oracle",
            text: "⚠ SIGNAL_LOST — Oracle unreachable. Retry transmission.",
          },
        ]);
        if (
          statusRef.current !== "TERMINATED" &&
          statusRef.current !== "EXPIRED"
        )
          setStatus("STANDBY");
      }
    },
    [playAudio, isDead]
  );
  // ── Azure STT ───────────────────────────────────────────────────────────
  const startListening = useCallback(async () => {
    if (isDead || status === "PROCESSING" || status === "TRANSMITTING") return;
    if (status === "LISTENING" && recognizerRef.current) {
      try {
        recognizerRef.current.close();
      } catch {
        /* */
      }
      recognizerRef.current = null;
      setStatus("STANDBY");
      setCurrentTranscript("");
      return;
    }
    try {
      const sdk = await import("microsoft-cognitiveservices-speech-sdk");
      const key = process.env.NEXT_PUBLIC_AZURE_SPEECH_KEY;
      const region = process.env.NEXT_PUBLIC_AZURE_SPEECH_REGION;
      if (!key || !region) {
        setMessages((p) => [
          ...p,
          {
            role: "oracle",
            text: "⚠ EARS_OFFLINE — Azure credentials not loaded.",
          },
        ]);
        return;
      }
      const sc = sdk.SpeechConfig.fromSubscription(key, region);
      sc.speechRecognitionLanguage = "ka-GE";
      const ac = sdk.AudioConfig.fromDefaultMicrophoneInput();
      const rec = new sdk.SpeechRecognizer(sc, ac);
      recognizerRef.current = rec;
      setStatus("LISTENING");
      setCurrentTranscript("");
      rec.recognizing = (_: any, e: { result: { text: string } }) =>
        setCurrentTranscript(e.result.text);
      rec.recognizeOnceAsync(
        (result: any) => {
          recognizerRef.current = null;
          setCurrentTranscript("");
          if (
            result.reason === sdk.ResultReason.RecognizedSpeech &&
            result.text
          )
            handleUserMessage(result.text);
          else if (
            statusRef.current !== "TERMINATED" &&
            statusRef.current !== "EXPIRED"
          )
            setStatus("STANDBY");
          try {
            rec.close();
          } catch {
            /* */
          }
        },
        (err: any) => {
          console.error("[Aurora] STT error:", err);
          recognizerRef.current = null;
          setCurrentTranscript("");
          if (
            statusRef.current !== "TERMINATED" &&
            statusRef.current !== "EXPIRED"
          )
            setStatus("STANDBY");
          try {
            rec.close();
          } catch {
            /* */
          }
        }
      );
    } catch (err) {
      console.error("[Aurora] Speech SDK load failed:", err);
      setMessages((p) => [
        ...p,
        { role: "oracle", text: "⚠ EARS_OFFLINE — Speech SDK failed." },
      ]);
      setStatus("STANDBY");
    }
  }, [handleUserMessage, isDead, status]);
  // ── Text Submit ─────────────────────────────────────────────────────────
  const handleTextSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!textInput.trim()) return;
      handleUserMessage(textInput.trim());
      setTextInput("");
    },
    [textInput, handleUserMessage]
  );
  // ── Reset ───────────────────────────────────────────────────────────────
  const resetSession = useCallback(() => {
    sessionStorage.removeItem(SESSION_KEY);
    setTimeLeft(SESSION_DURATION);
    setStatus("STANDBY");
    setMessages([{ role: "oracle", text: HANDSHAKE }]);
    conversationRef.current = [{ role: "assistant", content: HANDSHAKE }];
  }, []);
  // ── Cleanup on close ───────────────────────────────────────────────────
  useEffect(() => {
    if (isOpen) return;
    if (recognizerRef.current) {
      try {
        recognizerRef.current.close();
      } catch {
        /* */
      }
      recognizerRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = "";
    }
    setCurrentTranscript("");
  }, [isOpen]);
  // ═══════════════════════════════════════════════════════════════════════════
  // SVG RING RENDERER
  // ═══════════════════════════════════════════════════════════════════════════
  const renderRingSegments = (glow: boolean) =>
    waveformData.map((val, i) => {
      const angle = (i / RING_SEGMENTS) * Math.PI * 2 - Math.PI / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const ext = BASE_EXT + val * MAX_EXT;
      const x1 = CENTER + cos * INNER_R;
      const y1 = CENTER + sin * INNER_R;
      const x2 = CENTER + cos * (INNER_R + ext);
      const y2 = CENTER + sin * (INNER_R + ext);
      const alpha = isDead
        ? 0.06 + val * 0.15
        : isActive
        ? 0.3 + val * 0.7
        : 0.06 + val * 0.18;
      const color = isDead
        ? `rgba(183, 28, 28, ${alpha})`
        : isActive
        ? `rgba(232, 200, 117, ${alpha})`
        : `rgba(107, 91, 62, ${alpha})`;
      return (
        <line
          key={`${glow ? "g" : "s"}-${i}`}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={color}
          strokeWidth={glow ? (isActive ? 3.5 : 1.8) : isActive ? 2.2 : 1.2}
          strokeLinecap="round"
        />
      );
    });
  // ═══════════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* ── Backdrop ────────────────────────────────────────────── */}
          <motion.div
            key="au-backdrop"
            variants={backdropV}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={onClose}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 10000,
              background: "rgba(0, 0, 0, 0.5)",
              backdropFilter: "blur(4px)",
              WebkitBackdropFilter: "blur(4px)",
            }}
          />
          {/* ── Terminal ────────────────────────────────────────────── */}
          <motion.div
            key="au-terminal"
            variants={terminalV}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              width: "90vw",
              maxWidth: 1100,
              height: "80vh",
              zIndex: 10001,
              background: `linear-gradient(165deg, ${OBSIDIAN} 0%, rgba(10, 9, 16, 0.58) 50%, ${OBSIDIAN} 100%)`,
              backdropFilter: "blur(15px)",
              WebkitBackdropFilter: "blur(15px)",
              border: `1px solid ${
                isActive
                  ? "rgba(197, 160, 89, 0.22)"
                  : "rgba(107, 91, 62, 0.12)"
              }`,
              borderRadius: "1rem",
              boxShadow: isActive
                ? "0 0 60px rgba(255, 215, 0, 0.15), inset 0 0 20px rgba(255, 215, 0, 0.05)" // The Massive Bloom
                : "0 40px 100px rgba(0, 0, 0, 0.8)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              fontFamily: "var(--au-mono), monospace",
              transition: "border-color 0.6s ease, box-shadow 0.6s ease",
            }}
          >
            {/* Scanline overlay */}
            <div className="oracle-scanlines" />
            {/* ─── BRAND LOGO ────────────────────────────────────────── */}
            <div
              style={{
                padding: "0.75rem 1.5rem 0.25rem",
                textAlign: "center",
                flexShrink: 0,
                position: "relative",
                zIndex: 3,
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontSize: "1rem",
                  fontWeight: 900,
                  letterSpacing: "0.45em",
                  color: isActive ? GOLD_BRIGHT : BRONZE,
                  textShadow: isActive
                    ? `0 0 24px rgba(197, 160, 89, 0.18)`
                    : "none",
                  transition: "color 0.6s ease, text-shadow 0.6s ease",
                  fontFamily: "'Inter', 'Helvetica Neue', Arial, sans-serif",
                  textTransform: "uppercase",
                }}
              >
                ALIGATOR
              </h2>
              <span
                style={{
                  fontSize: "0.36rem",
                  letterSpacing: "0.5em",
                  color: isActive
                    ? "rgba(197, 160, 89, 0.35)"
                    : "rgba(107, 91, 62, 0.2)",
                  transition: "color 0.6s ease",
                }}
              >
                INTELLIGENCE PROTOCOL
              </span>
            </div>
            {/* ─── AVATAR CONSOLE + CIRCULAR RING ────────────────────── */}
            <div
              style={{
                position: "relative",
                width: 140,
                height: 140,
                margin: "0 auto",
                flexShrink: 0,
                zIndex: 3,
              }}
            >
              {/* SVG Ring Visualizer */}
              <svg
                viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  animation: isActive
                    ? "ring-rotate 60s linear infinite"
                    : "none",
                }}
              >
                <defs>
                  <filter id="au-glow">
                    <feGaussianBlur stdDeviation="3.5" result="blur" />
                    <feComposite
                      in="SourceGraphic"
                      in2="blur"
                      operator="over"
                    />
                  </filter>
                  {/* Circular clip for avatar */}
                  <clipPath id="avatar-clip">
                    <circle cx={CENTER} cy={CENTER} r="40" />
                  </clipPath>
                </defs>
                {/* Static base ring */}
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={INNER_R - 1}
                  fill="none"
                  stroke={
                    isActive
                      ? "rgba(197, 160, 89, 0.1)"
                      : "rgba(107, 91, 62, 0.06)"
                  }
                  strokeWidth="0.5"
                  style={{ transition: "stroke 0.6s ease" }}
                />
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r="42"
                  fill="none"
                  stroke={
                    isActive
                      ? "rgba(197, 160, 89, 0.08)"
                      : "rgba(107, 91, 62, 0.04)"
                  }
                  strokeWidth="0.5"
                  style={{ transition: "stroke 0.6s ease" }}
                />
                {/* Glow layer */}
                <g
                  filter="url(#au-glow)"
                  opacity={isActive ? 0.55 : 0.08}
                  style={{ transition: "opacity 0.6s ease" }}
                >
                  {renderRingSegments(true)}
                </g>
                {/* Sharp layer */}
                <g>{renderRingSegments(false)}</g>
              </svg>
              {/* Avatar Image */}
              <div
                style={{
                  position: "absolute",
                  top: "50%",
                  left: "50%",
                  transform: "translate(-50%, -50%)",
                  width: 78,
                  height: 78,
                  borderRadius: "50%",
                  overflow: "hidden",
                  border: `1.5px solid ${
                    status === "LISTENING"
                      ? "rgba(74, 222, 128, 0.4)"
                      : isActive
                      ? "rgba(197, 160, 89, 0.3)"
                      : "rgba(107, 91, 62, 0.12)"
                  }`,
                  boxShadow:
                    status === "LISTENING"
                      ? "0 0 16px rgba(74, 222, 128, 0.12)"
                      : isActive
                      ? `0 0 20px rgba(197, 160, 89, 0.08)`
                      : "none",
                  transition: "border-color 0.5s ease, box-shadow 0.5s ease",
                  animation:
                    status === "LISTENING"
                      ? "avatar-pulse 2s ease-in-out infinite"
                      : "none",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/aurora.png"
                  alt="Aurora"
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    filter: isActive
                      ? "grayscale(0) brightness(1.05)"
                      : "grayscale(0.85) brightness(0.4)",
                    transition: "filter 0.6s ease",
                  }}
                />
              </div>
            </div>
            {/* ─── STATUS LABEL ───────────────────────────────────────── */}
            <div
              style={{
                textAlign: "center",
                padding: "0.2rem 0 0.35rem",
                flexShrink: 0,
                zIndex: 3,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "0.45rem",
              }}
            >
              {/* Dot */}
              <div
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: "50%",
                  flexShrink: 0,
                  background:
                    status === "LISTENING"
                      ? "#4ade80"
                      : status === "TRANSMITTING"
                      ? GOLD_BRIGHT
                      : isDead
                      ? "rgba(183, 28, 28, 0.5)"
                      : "rgba(107, 91, 62, 0.3)",
                  boxShadow:
                    status === "LISTENING"
                      ? "0 0 6px #4ade80"
                      : status === "TRANSMITTING"
                      ? `0 0 6px ${GOLD}`
                      : "none",
                  animation: isActive
                    ? "dot-pulse 1.2s ease-in-out infinite"
                    : "none",
                  transition: "background 0.3s ease",
                }}
              />
              <span
                style={{
                  fontSize: "0.42rem",
                  letterSpacing: "0.3em",
                  color: isDead
                    ? "rgba(183, 28, 28, 0.45)"
                    : isActive
                    ? "rgba(197, 160, 89, 0.55)"
                    : "rgba(107, 91, 62, 0.25)",
                  transition: "color 0.5s ease",
                }}
              >
                {STATUS_LABELS[status]}
              </span>
            </div>
            {/* ─── SEPARATOR ──────────────────────────────────────────── */}
            <div
              style={{
                height: 1,
                margin: "0 1.25rem",
                flexShrink: 0,
                background: `linear-gradient(to right, transparent, ${
                  isActive
                    ? "rgba(197, 160, 89, 0.12)"
                    : "rgba(107, 91, 62, 0.06)"
                }, transparent)`,
                transition: "background 0.6s ease",
              }}
            />
            {/* ─── LIVE TRANSCRIPT ─────────────────────────────────────── */}
            {currentTranscript && (
              <div
                style={{
                  padding: "0.5rem 1.4rem",
                  textAlign: "center",
                  flexShrink: 0,
                  zIndex: 3,
                }}
              >
                <span
                  style={{
                    fontSize: "0.56rem",
                    letterSpacing: "0.06em",
                    color: "rgba(74, 222, 128, 0.55)",
                    fontStyle: "italic",
                  }}
                >
                  ⟫ {currentTranscript}
                </span>
              </div>
            )}
            {/* ─── TRANSMISSION LOG (65% of terminal) ─────────────────── */}
            <div
              className="oracle-log-scroll"
              style={{
                flex: 6.5,
                overflowY: "auto",
                padding: "1rem 2rem",
                display: "flex",
                flexDirection: "column",
                gap: "1rem",
                minHeight: 0,
                zIndex: 3,
                scrollbarWidth: "thin",
                scrollbarColor: `${GOLD_DIM} transparent`,
              }}
            >
              {messages.length === 0 && (
                <div
                  style={{
                    textAlign: "center",
                    padding: "2.5rem 0",
                    color: "rgba(107, 91, 62, 0.15)",
                    fontSize: "0.44rem",
                    letterSpacing: "0.35em",
                  }}
                >
                  ▪ AWAITING_SIGNAL_LOCK ▪
                </div>
              )}
              {messages.map((msg, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    gap: "0.6rem",
                    alignItems: "flex-start",
                  }}
                >
                  <span
                    style={{
                      color:
                        msg.role === "oracle"
                          ? isActive
                            ? GOLD_BRIGHT
                            : GOLD
                          : "rgba(255, 255, 255, 0.3)",
                      fontSize: "0.5rem",
                      fontWeight: 700,
                      letterSpacing: "0.1em",
                      flexShrink: 0,
                      marginTop: 3,
                      transition: "color 0.3s ease",
                    }}
                  >
                    {msg.role === "oracle" ? "◈ AUR" : "◇ OPR"}
                  </span>
                  <p
                    style={{
                      color:
                        msg.role === "oracle"
                          ? "rgba(220, 195, 145, 0.88)"
                          : "rgba(255, 255, 255, 0.55)",
                      fontSize: "0.82rem",
                      lineHeight: 1.7,
                      margin: 0,
                      wordBreak: "break-word",
                      fontFamily: "var(--au-mono), monospace",
                      letterSpacing: "0.01em",
                    }}
                  >
                    {msg.text}
                  </p>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
            {/* ─── SEPARATOR ──────────────────────────────────────────── */}
            <div
              style={{
                height: 1,
                margin: "0 1.25rem",
                flexShrink: 0,
                background: `linear-gradient(to right, transparent, ${
                  isActive
                    ? "rgba(197, 160, 89, 0.12)"
                    : "rgba(107, 91, 62, 0.06)"
                }, transparent)`,
              }}
            />
            {/* ─── INPUT BAR ──────────────────────────────────────────── */}
            <div
              style={{
                padding: "0.65rem 2rem",
                display: "flex",
                alignItems: "center",
                gap: "0.6rem",
                flexShrink: 0,
                zIndex: 3,
              }}
            >
              {/* Mic Button */}
              <button
                onClick={startListening}
                disabled={isInputDisabled}
                aria-label={status === "LISTENING" ? "Stop" : "Speak"}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: "50%",
                  border: `1.5px solid ${
                    status === "LISTENING"
                      ? "rgba(74, 222, 128, 0.45)"
                      : isInputDisabled
                      ? "rgba(183, 28, 28, 0.12)"
                      : isActive
                      ? "rgba(197, 160, 89, 0.25)"
                      : "rgba(107, 91, 62, 0.12)"
                  }`,
                  background:
                    status === "LISTENING"
                      ? "rgba(74, 222, 128, 0.06)"
                      : "rgba(197, 160, 89, 0.02)",
                  cursor: isInputDisabled ? "not-allowed" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  opacity: isInputDisabled ? 0.3 : 1,
                  transition: "all 0.3s ease",
                  animation:
                    status === "LISTENING"
                      ? "mic-pulse 1.5s ease-in-out infinite"
                      : "none",
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={
                    status === "LISTENING"
                      ? "#4ade80"
                      : isInputDisabled
                      ? "rgba(183,28,28,0.3)"
                      : isActive
                      ? GOLD
                      : BRONZE
                  }
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="9" y="2" width="6" height="12" rx="3" />
                  <path d="M5 10a7 7 0 0 0 14 0" />
                  <line x1="12" y1="17" x2="12" y2="22" />
                  <line x1="8" y1="22" x2="16" y2="22" />
                </svg>
              </button>
              {/* Text Input */}
              <form
                onSubmit={handleTextSubmit}
                style={{ display: "flex", flex: 1, gap: "0.4rem" }}
              >
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  disabled={isInputDisabled}
                  placeholder={
                    isInputDisabled ? "LOCKED" : "Type transmission..."
                  }
                  style={{
                    flex: 1,
                    padding: "0.5rem 0.7rem",
                    background: "rgba(197, 160, 89, 0.02)",
                    border: `1px solid ${
                      isActive
                        ? "rgba(197, 160, 89, 0.1)"
                        : "rgba(107, 91, 62, 0.06)"
                    }`,
                    borderRadius: "0.4rem",
                    color: "rgba(255, 255, 255, 0.7)",
                    fontSize: "0.6rem",
                    fontFamily: "var(--au-mono), monospace",
                    letterSpacing: "0.04em",
                    outline: "none",
                    opacity: isInputDisabled ? 0.25 : 1,
                    transition: "border-color 0.3s ease, opacity 0.3s ease",
                  }}
                  onFocus={(e) => {
                    if (!isInputDisabled)
                      e.currentTarget.style.borderColor =
                        "rgba(197, 160, 89, 0.3)";
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = isActive
                      ? "rgba(197, 160, 89, 0.1)"
                      : "rgba(107, 91, 62, 0.06)";
                  }}
                />
                <button
                  type="submit"
                  disabled={isInputDisabled || !textInput.trim()}
                  style={{
                    padding: "0.5rem 0.85rem",
                    background: "rgba(197, 160, 89, 0.06)",
                    border: `1px solid ${
                      isActive
                        ? "rgba(197, 160, 89, 0.15)"
                        : "rgba(107, 91, 62, 0.08)"
                    }`,
                    borderRadius: "0.4rem",
                    color: isActive ? GOLD : BRONZE,
                    fontSize: "0.44rem",
                    fontWeight: 700,
                    letterSpacing: "0.2em",
                    fontFamily: "var(--au-mono), monospace",
                    cursor:
                      isInputDisabled || !textInput.trim()
                        ? "not-allowed"
                        : "pointer",
                    opacity: isInputDisabled || !textInput.trim() ? 0.2 : 1,
                    transition: "all 0.2s ease",
                    flexShrink: 0,
                  }}
                >
                  SEND
                </button>
              </form>
            </div>
            {/* ─── FOOTER ─────────────────────────────────────────────── */}
            <div
              style={{
                padding: "0.55rem 2rem",
                borderTop: `1px solid ${
                  isActive
                    ? "rgba(197, 160, 89, 0.06)"
                    : "rgba(107, 91, 62, 0.03)"
                }`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexShrink: 0,
                zIndex: 3,
              }}
            >
              {/* Timer */}
              <span
                style={{
                  fontSize: "0.56rem",
                  fontWeight: 700,
                  letterSpacing: "0.12em",
                  fontVariantNumeric: "tabular-nums",
                  color: isWarning
                    ? "#B71C1C"
                    : isDead
                    ? "rgba(183, 28, 28, 0.35)"
                    : isActive
                    ? GOLD
                    : BRONZE,
                  animation: isWarning
                    ? "timer-blink 0.5s ease-in-out infinite"
                    : "none",
                  transition: "color 0.3s ease",
                }}
              >
                {formatTime(timeLeft)}
              </span>
              {/* Meta */}
              <span
                style={{
                  fontSize: "0.34rem",
                  letterSpacing: "0.15em",
                  color: "rgba(107, 91, 62, 0.18)",
                }}
              >
                GROQ ▪ AZURE ▪ XI
              </span>
              {/* Terminate / Reset */}
              {status === "EXPIRED" ? (
                <button
                  onClick={resetSession}
                  style={{
                    padding: "0.28rem 0.75rem",
                    background: "rgba(197, 160, 89, 0.04)",
                    border: `1px solid rgba(197, 160, 89, 0.15)`,
                    borderRadius: 3,
                    color: "rgba(197, 160, 89, 0.45)",
                    fontFamily: "var(--au-mono), monospace",
                    fontSize: "0.42rem",
                    fontWeight: 600,
                    letterSpacing: "0.18em",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor =
                      "rgba(197, 160, 89, 0.35)";
                    e.currentTarget.style.color = GOLD;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor =
                      "rgba(197, 160, 89, 0.15)";
                    e.currentTarget.style.color = "rgba(197, 160, 89, 0.45)";
                  }}
                >
                  REINIT
                </button>
              ) : (
                <button className="oracle-terminate-btn" onClick={onClose}>
                  TERMINATE_FEED
                </button>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
export default TransmissionTerminal;
