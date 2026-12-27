"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Gamepad2, Heart } from "lucide-react";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

type Room = { id: string; code: string; host_id: string; status: string; rounds: number; turn_seconds: number; current_round: number; turn_index: number };
type Player = { room_id: string; user_id: string; nickname: string; emoji: string; score: number; chaos_bonus: number; guess_bonus: number; joined_at: string };
type Statement = { id: string; room_id: string; player_id: string; round_number: number; body: string; status: string; created_at: string };
type ChaosSubmission = { id: string; room_id: string; player_id: string; prompt: string; body: string; status: string };
type Guess = { room_id: string; player_id: string; guess: number; last_words: string | null; guess_accuracy: number | null };

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
let client: SupabaseClient | null = null;
function getSupabase() {
  if (!URL || !KEY) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local");
  if (!client) client = createClient(URL, KEY);
  return client;
}
let lastLeavePartySoundAt = 0;
let leavePartyAudioUnlocked = false;
function playLeavePartySound() {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !leavePartyAudioUnlocked) return;
  const now = Date.now();
  if (now - lastLeavePartySoundAt < 1800) return;
  lastLeavePartySoundAt = now;
  window.speechSynthesis.cancel();
  // Three progressively quieter calls create a playful spoken echo.
  [1, 0.62, 0.36].forEach((volume, index) => {
    window.setTimeout(() => {
      const voice = new SpeechSynthesisUtterance("gay");
      voice.volume = volume;
      voice.rate = 0.82;
      voice.pitch = 1.15;
      window.speechSynthesis.speak(voice);
    }, index * 430);
  });
}

const VOTE_VALUES = [1000, 500, 0, -500, -1000];
const EMOJIS = ["😎", "🤡", "🔥", "👽", "🗿", "🥶", "👑", "💀", "🦆", "🤠"];
const PROMPTS = ["Defend your most questionable life choice.", "Explain why you should be banned from a normal society.", "Give a TED Talk about your weirdest talent.", "Describe your villain origin story.", "Convince everyone that your biggest red flag is a green flag."];
const card: React.CSSProperties = { background: "rgba(22,12,54,.88)", border: "2px solid #8b56d8", borderRadius: 22, padding: 22, boxShadow: "0 12px 35px #09051b88" };
const button: React.CSSProperties = { border: 0, borderRadius: 14, padding: "13px 18px", background: "#ffe52b", color: "#21133e", fontWeight: 900, cursor: "pointer", width: "100%" };
const field: React.CSSProperties = { width: "100%", padding: 14, borderRadius: 12, border: "2px solid #d8c6ff", background: "#fff4d8", color: "#21133e", fontWeight: 700, outline: "none" };

export default function Home() {
  useEffect(() => {
    const unlockLeavePartyAudio = () => { leavePartyAudioUnlocked = true; };
    document.addEventListener("pointerdown", unlockLeavePartyAudio, { once: true });
    return () => document.removeEventListener("pointerdown", unlockLeavePartyAudio);
  }, []);
  const [screen, setScreen] = useState<"home" | "device">("home");
  const [deviceMode, setDeviceMode] = useState<"create" | "join">("create");
  const openDevice = (kind: "create" | "join") => { setDeviceMode(kind); setScreen("device"); };
  const [userId, setUserId] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [nickname, setNickname] = useState("");
  const [emoji, setEmoji] = useState("😎");
  const [rounds, setRounds] = useState(3);
  const [seconds, setSeconds] = useState(60);
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [statements, setStatements] = useState<Statement[]>([]);
  const [chaos, setChaos] = useState<ChaosSubmission[]>([]);
  const [guesses, setGuesses] = useState<Guess[]>([]);
  const [statementText, setStatementText] = useState("");
  const [chaosText, setChaosText] = useState("");
  const [chaosPrompt, setChaosPrompt] = useState(PROMPTS[0]);
  const [guessText, setGuessText] = useState("");
  const [lastWords, setLastWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Your friends decide your aura. Good luck.");
  const [error, setError] = useState("");
  const [hasSubmittedChaos, setHasSubmittedChaos] = useState(false);
  const [hasGuessed, setHasGuessed] = useState(false);
  const [navModal, setNavModal] = useState<"warning-one" | "warning-two" | "bhopali" | null>(null);
  const [bhopaliAnswer, setBhopaliAnswer] = useState("");
  const [bhopaliQuestion, setBhopaliQuestion] = useState("");
  const [audioNotice, setAudioNotice] = useState("");
  const playedRevealRooms = useRef<Set<string>>(new Set());

  const bhopaliQuestions = [
    "Which place in Bhopal is famous for poha?",
    "What is another name for Bhopal's Lower Lake?",
    "Where would you recommend the best pasta in Bhopal?",
    "Where can someone find the best chicken in Bhopal?",
    "Which place would you take a first-time visitor to in Bhopal?",
  ];

  function playPlaceholderAudio(file: string, label: string) {
    const audio = new Audio(file);
    audio.play().then(() => setAudioNotice("Audio played.")).catch(() =>
      setAudioNotice(`${label} audio is ready for your file. Add it at ${file.replace(/^\//, "")} to enable playback.`)
    );
  }

  const me = players.find((p) => p.user_id === userId);
  const orderedPlayers = useMemo(() => [...players].sort((a,b) => new Date(a.joined_at).getTime() - new Date(b.joined_at).getTime()), [players]);
  const myTurn = !!room && orderedPlayers[room.turn_index]?.user_id === userId;
  const activeStatement = statements.find((s) => s.status === "voting") || statements[0];
  const myChaos = chaos.find((c) => c.player_id === userId);
  const allChaosSubmitted = players.length > 0 && chaos.length >= players.length;
  const allChaosClosed = chaos.length > 0 && chaos.every((c) => c.status === "closed");

  const ensureAuth = useCallback(async () => {
    const sb = getSupabase();
    const { data: sessionData } = await sb.auth.getSession();
    let uid = sessionData.session?.user.id;
    if (!uid) {
      const { data, error: authError } = await sb.auth.signInAnonymously();
      if (authError) throw authError;
      uid = data.user?.id;
    }
    if (!uid) throw new Error("Could not create an anonymous player session. Check Supabase Auth settings.");
    setUserId(uid);
    return uid;
  }, []);

  const refresh = useCallback(async (id: string) => {
    const sb = getSupabase();
    const { data: r, error: re } = await sb.from("rooms").select("*").eq("id", id).single();
    if (re) throw re;
    setRoom(r as Room);
    const [p, s, c, g] = await Promise.all([
      sb.from("players").select("*").eq("room_id", id).order("joined_at"),
      sb.from("statements").select("*").eq("room_id", id).order("created_at", { ascending: false }),
      sb.from("chaos_submissions").select("*").eq("room_id", id),
      sb.from("score_guesses").select("*").eq("room_id", id),
    ]);
    if (p.error) throw p.error;
    if (s.error) throw s.error;
    if (c.error) throw c.error;
    if (g.error && r.status === "reveal") throw g.error;
    setPlayers((p.data || []) as Player[]);
    setStatements((s.data || []) as Statement[]);
    setChaos((c.data || []) as ChaosSubmission[]);
    setGuesses((g.data || []) as Guess[]);
    setHasSubmittedChaos((c.data || []).some((x: any) => x.player_id === userId));
    setHasGuessed((g.data || []).some((x: any) => x.player_id === userId));
  }, [userId]);

  useEffect(() => { ensureAuth().catch((e) => setError(e.message)); }, [ensureAuth]);
  useEffect(() => {
    if (!room?.id) return;
    let active = true;
    const run = async () => { try { if (active) await refresh(room.id); } catch (e: any) { if (active) setError(e.message); } };
    const timer = window.setInterval(run, 1800);
    const sb = getSupabase();
    const channel = sb.channel(`aura-room-${room.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${room.id}` }, run)
      .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `room_id=eq.${room.id}` }, run)
      .on("postgres_changes", { event: "*", schema: "public", table: "statements", filter: `room_id=eq.${room.id}` }, run)
      .on("postgres_changes", { event: "*", schema: "public", table: "chaos_submissions", filter: `room_id=eq.${room.id}` }, run)
      .subscribe();
    run();
    return () => { active = false; window.clearInterval(timer); sb.removeChannel(channel); };
  }, [room?.id, refresh]);
  // Play the final songs once per room on every player's device: winner first, then last place.
  useEffect(() => {
    if (!room || room.status !== "reveal" || players.length < 2) return;
    if (playedRevealRooms.current.has(room.id)) return;

    const finalRanking = [...players].sort(
      (a, b) => (b.score + b.chaos_bonus + b.guess_bonus) - (a.score + a.chaos_bonus + a.guess_bonus)
    );
    if (finalRanking.length < 2) return;

    playedRevealRooms.current.add(room.id);
    const winnerAudio = new Audio("/audio/winner.mp3");
    const loserAudio = new Audio("/audio/loser.mp3");
    winnerAudio.preload = "auto";
    loserAudio.preload = "auto";
    winnerAudio.addEventListener("ended", () => {
      loserAudio.play().catch((error) => {
        console.warn("Could not play the last-place song:", error);
      });
    }, { once: true });
    winnerAudio.play().catch((error) => {
      console.warn("Could not play the winner song:", error);
    });
  }, [room?.id, room?.status, players]);

  async function action(fn: () => Promise<void>) {
    setBusy(true); setError("");
    try { await fn(); } catch (e: any) { setError(e?.message || "Something went wrong"); }
    finally { setBusy(false); }
  }
  async function createRoom() {
    await action(async () => {
      const uid = userId || await ensureAuth();
      const code = Math.random().toString(36).slice(2, 8).toUpperCase();
      const { data, error: e } = await getSupabase().rpc("create_aura_room", { p_code: code, p_nickname: nickname.trim(), p_emoji: emoji, p_rounds: rounds, p_turn_seconds: seconds });
      if (e) throw e;
      setRoomCode(code); await refresh(data as string); setMessage("Party created. Send the code to your friends!");
    });
  }
  async function joinRoom() {
    await action(async () => {
      await ensureAuth();
      const { data, error: e } = await getSupabase().rpc("join_aura_room", { p_code: roomCode.trim().toUpperCase(), p_nickname: nickname.trim(), p_emoji: emoji });
      if (e) throw e;
      await refresh(data as string); setMessage("You're in. Wait for the host to boot up the party.");
    });
  }
  async function startGame() {
    if (!room) return;
    await action(async () => { const { error: e } = await getSupabase().rpc("start_aura_game", { p_room: room.id }); if (e) throw e; await refresh(room.id); });
  }
  async function submitStatement() {
    if (!room) return;
    await action(async () => { const { error: e } = await getSupabase().rpc("submit_aura_statement", { p_room: room.id, p_body: statementText }); if (e) throw e; setStatementText(""); await refresh(room.id); });
  }
  async function voteStatement(statementId: string, value: number) {
    if (!room) return;
    await action(async () => { const { error: e } = await getSupabase().rpc("cast_aura_vote", { p_statement: statementId, p_value: value, p_comment: null }); if (e) throw e; await refresh(room.id); });
  }
  async function submitChaos() {
    if (!room) return;
    await action(async () => { const { error: e } = await getSupabase().rpc("submit_aura_chaos", { p_room: room.id, p_prompt: chaosPrompt, p_body: chaosText }); if (e) throw e; setChaosText(""); await refresh(room.id); });
  }
  async function voteChaos(id: string, value: number) {
    if (!room) return;
    await action(async () => { const { error: e } = await getSupabase().rpc("cast_aura_chaos_vote", { p_submission: id, p_value: value }); if (e) throw e; await refresh(room.id); });
  }
  async function submitGuess() {
    if (!room) return;
    await action(async () => { const { error: e } = await getSupabase().rpc("submit_aura_guess", { p_room: room.id, p_guess: Number(guessText), p_last_words: lastWords || null }); if (e) throw e; await refresh(room.id); });
  }
  async function leaveRoom() {
    if (!room) return;
    await action(async () => { const { error: e } = await getSupabase().rpc("leave_aura_room", { p_room: room.id }); if (e) throw e; setRoom(null); setPlayers([]); setStatements([]); setChaos([]); setGuesses([]); setRoomCode(""); });
  }
  function copyCode() { if (room) navigator.clipboard?.writeText(room.code).then(() => setMessage("Party code copied!")); }

  const title = <div style={{ textAlign: "center", marginBottom: 20 }}><div style={{ color: "#ffe52b", letterSpacing: 5, fontSize: 12, fontWeight: 900 }}>AURA OS // 1999</div><h1 style={{ fontSize: "clamp(36px,7vw,62px)", lineHeight: .95, margin: "12px 0", color: "#fff4d8", textShadow: "4px 4px #7a3fc4", fontWeight: 1000 }}>AURA<br/>CALCULATOR</h1><div style={{ color: "#bfa3ff", fontSize: 11, letterSpacing: 3 }}>WE EXIST FOR NO PURPOSE</div></div>;
  const shell: React.CSSProperties = { minHeight: "100vh", padding: 24, color: "#fff4d8", background: "radial-gradient(circle at 50% 0%,#412078,#160d34 55%,#09051b)", fontFamily: "'Courier New', monospace" };
  const wrap: React.CSSProperties = { width: screen === "home" ? "min(100%,1440px)" : "min(100%,980px)", margin: "0 auto" };
  const muted: React.CSSProperties = { color: "#bfa3ff", fontSize: 12 };

  return <main style={shell}><div style={wrap}>
    {!room && screen === "home" && <>
      <div className="topbar"><a className="brand" href="#top"><span className="brand-icon">A</span> AURA <span className="brand-soft">CALCULATOR</span></a><nav><a href="#how">HOW TO PLAY</a><a href="#about">ABOUT</a><a href="#contact">CONTACT</a></nav><span className="top-pill"><span className="blink" /> COMPLETELY UNNECESSARY</span></div>
      <AnimatePresence mode="wait">        {screen === "home" && (
          <motion.div
            key="home"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className="home-screen"
            id="top"
          >
            <div className="hero-kicker">
              <span>✳ MADE FOR THE GROUP CHAT</span>
              <span>NO PURPOSE. MAXIMUM DAMAGE.</span>
            </div>
            <div className="hero-stage">
              <div className="lego-frame">
                <div className="lego-studs">
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
                <div className="lego-inner">
                  <div className="pixel-label">
                    THE FRIEND-GROUP JUDGEMENT ENGINE
                  </div>
                  <div className="title-wrap">
                    <h1>
                      <span>AURA</span>
                      <span className="title-second">CALCULATOR</span>
                    </h1>
                    <div className="pixel-star star-one">✦</div>
                    <div className="pixel-star star-two">✳</div>
                    <div className="sticker-float sticker-one">👑</div>
                    <div className="sticker-float sticker-two">💀</div>
                    <div className="sticker-float sticker-three">🕹️</div>
                  </div>
                  <div className="tetris-box">
                    <div className="tetris-caption">
                      LIVE GAMEPLAY // NO SKILL REQUIRED
                    </div>
                    <Tetris />
                  </div>
                </div>
              </div>
              <img
                className="sticker sticker-a"
                src="/stickers/aura-crown.webp"
              />
              <img
                className="sticker sticker-b"
                src="/stickers/retro-gamer.webp"
              />
              <img
                className="sticker sticker-c"
                src="/stickers/aura-chaos.webp"
              />
            </div>
            <p className="tagline">
              the world does not need it
              <br />
              <b>but your friends group does need it.</b>
            </p>
            <div className="hero-actions" style={{ flexWrap: "wrap" }}>
              <button className="btn btn-dark" onClick={() => { setAudioNotice(""); setNavModal("warning-one"); }}>⚠ DO NOT PRESS THIS · WARNING</button>
              <button className="btn btn-yellow" onClick={() => { setBhopaliQuestion(bhopaliQuestions[Math.floor(Math.random() * bhopaliQuestions.length)]); setBhopaliAnswer(""); setAudioNotice(""); setNavModal("bhopali"); }}>ARE YOU BHOPALI? ✦</button>
              <button
                className="btn btn-dark"
                onClick={() => openDevice("create")}
              >
                CREATE A PARTY <ArrowUpRight size={17} />
              </button>
              <button
                className="btn btn-yellow"
                onClick={() => openDevice("join")}
              >
                JOIN A PARTY <Gamepad2 size={18} />
              </button>
            </div>
            <div className="micro-stats">
              <span>01 — OPEN THE APP</span>
              <span>02 — GET JUDGED</span>
              <span>03 — LOSE FRIENDS</span>
            </div>
            <section className="about-section" id="about">
              <div className="section-eyebrow">01 / ABOUT THIS NONSENSE</div>
              <h2>
                A multiplayer game for people
                <br />
                who take <em>nothing</em> seriously.
              </h2>
              <p>
                Aura Calculator turns your friend group's usual roasting session
                into a full-blown judgement engine. Share your achievements,
                questionable decisions and embarrassing incidents. Your friends
                vote. Your aura pays the price.
              </p>
              <div className="about-grid">
                <div>
                  <strong>3 ROUNDS</strong>
                  <small>Every player gets their moment.</small>
                </div>
                <div>
                  <strong>5 VOTES</strong>
                  <small>From legendary to aura bankrupt.</small>
                </div>
                <div>
                  <strong>1 WINNER</strong>
                  <small>And absolutely no character development.</small>
                </div>
              </div>
              <div className="about-sticker-tray">
                <img src="/stickers/aura-doodle.webp" />
                <img src="/stickers/aura-crown.webp" />
                <img src="/stickers/retro-gamer.webp" />
                <span>WHAT IS THE MEANING OF SIGNIFICANT?</span>
                <span>CLICK AROUND.</span>
                <span>NO THOUGHTS. JUST VOTES.</span>
              </div>
            </section>
            <section className="how-section" id="how">
              <div className="section-eyebrow">02 / THE VERY SIMPLE RULES</div>
              <h2>
                How to lose aura
                <br />
                <em>professionally.</em>
              </h2>
              <div className="steps">
                <div>
                  <b>01</b>
                  <strong>MAKE A ROOM</strong>
                  <p>Host a party. Send the code. Gather your judges.</p>
                </div>
                <div>
                  <b>02</b>
                  <strong>TELL YOUR STORY</strong>
                  <p>
                    Drop an achievement, confession or questionable life choice.
                  </p>
                </div>
                <div>
                  <b>03</b>
                  <strong>GET COOKED</strong>
                  <p>
                    Everyone votes. The app calculates your public humiliation.
                  </p>
                </div>
                <div>
                  <b>04</b>
                  <strong>FACE THE REVEAL</strong>
                  <p>Guess your score. Discover your true aura status.</p>
                </div>
              </div>
            </section>
            <section className="contact-section" id="contact">
              <div>
                <div className="section-eyebrow">03 / HAVE A COMPLAINT?</div>
                <h2>
                  We won't
                  <br />
                  take it seriously.
                </h2>
                <p>
                  For bugs, feedback or absolutely unnecessary conversations.
                </p>
              </div>
              <div className="contact-links">
                <a href="tel:7389004481">☎ &nbsp; 7389004481</a>
                <a href="mailto:ashish.sagu2007@gmail.com">
                  ✉ &nbsp; ashish.sagu2007@gmail.com
                </a>
              </div>
            </section>
            <footer>
              <span>© 2026 AURA CALCULATOR</span>
              <span>
                YOUR FRIENDS DECIDE YOUR AURA. THE APP MAKES IT OFFICIAL.
              </span>
              <span>
                BUILT FOR NO REASON <Heart size={12} fill="currentColor" />
              </span>
            </footer>
          </motion.div>
        )}
</AnimatePresence>
    </>}
    {!room && screen === "device" && <div style={{ marginBottom: 18 }}><button onClick={() => setScreen("home")} style={{ ...button, background: "#d8c6ff", marginBottom: 14 }}>← BACK HOME</button></div>}
    {screen !== "home" && !room && title}
    {navModal && <div role="dialog" aria-modal="true" aria-labelledby="extra-modal-title" onClick={(e) => { if (e.target === e.currentTarget) setNavModal(null); }} style={{ position: "fixed", inset: 0, zIndex: 2000, background: "#080414dd", display: "grid", placeItems: "center", padding: 18 }}>
      <section style={{ width: "min(440px, 100%)", padding: 24, background: "#fff1a8", color: "#21133e", border: "4px solid #120b2a", borderRadius: 8, boxShadow: "8px 8px 0 #ff4f9a", fontFamily: "'Courier New', monospace", textAlign: "center" }}>
        {navModal === "warning-one" && <><div style={{ fontSize: 34 }}>☠️</div><h2 id="extra-modal-title" style={{ fontWeight: 1000 }}>ARE YOU SURE?</h2><p>This button has absolutely no useful purpose.</p><div style={{ display: "flex", gap: 10 }}><button onClick={() => setNavModal(null)} style={{ ...button, background: "#c7ff9b" }}>NO, ESCAPE</button><button onClick={() => setNavModal("warning-two")} style={{ ...button, background: "#ff8298" }}>YES</button></div></>}
        {navModal === "warning-two" && <><div style={{ fontSize: 34 }}>⚠️</div><h2 id="extra-modal-title" style={{ fontWeight: 1000 }}>PAKKA SURE?</h2><p>Last chance. There is no going back. Probably.</p><div style={{ display: "flex", gap: 10 }}><button onClick={() => setNavModal(null)} style={{ ...button, background: "#c7ff9b" }}>NO, NOT PAKKA</button><button onClick={() => { setNavModal(null); playPlaceholderAudio("/audio/do-not-press-warning.mp3", "Do not press"); }} style={{ ...button, background: "#ff8298" }}>YES, PAKKA</button></div></>}
        {navModal === "bhopali" && <><div style={{ fontSize: 34 }}>🌆</div><h2 id="extra-modal-title" style={{ fontWeight: 1000 }}>ARE YOU BHOPALI?</h2><p style={{ fontWeight: 900 }}>{bhopaliQuestion}</p><input autoFocus value={bhopaliAnswer} onChange={e => setBhopaliAnswer(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && bhopaliAnswer.trim()) { playPlaceholderAudio("/audio/american-bhopali.mp3", "American Bhopali"); setAudioNotice("Answer accepted. The Bhopali audio will play when you add it."); } }} placeholder="Type your answer..." style={{ ...field, margin: "8px 0 14px", border: "3px solid #21133e" }} /><button disabled={!bhopaliAnswer.trim()} onClick={() => { playPlaceholderAudio("/audio/american-bhopali.mp3", "American Bhopali"); }} style={{ ...button, background: "#c7ff9b" }}>SUBMIT ANSWER ▶</button><button onClick={() => { setBhopaliQuestion(bhopaliQuestions[Math.floor(Math.random() * bhopaliQuestions.length)]); setBhopaliAnswer(""); setAudioNotice(""); }} style={{ ...button, background: "#d8c6ff", marginTop: 9 }}>ANOTHER QUESTION ↻</button></>}
        {audioNotice && <p role="status" style={{ marginTop: 14, fontSize: 11, fontWeight: 800 }}>{audioNotice}</p>}
        <button onClick={() => setNavModal(null)} style={{ marginTop: 14, border: 0, background: "transparent", color: "#5d3a83", fontWeight: 900, cursor: "pointer" }}>CLOSE ✕</button>
      </section>
    </div>}
    {error && <div style={{ ...card, borderColor: "#ff6b83", color: "#ffd9df", marginBottom: 14 }}>⚠ {error}</div>}
    {!room && screen === "device" ? <section style={card}>
      <div style={{ textAlign: "center", color: "#c7ff9b", fontWeight: 900, marginBottom: 14 }}>{deviceMode === "create" ? "NEW PARTY DETECTED" : "JOINING THE CHAOS"}</div>
      <label style={muted}>YOUR NICKNAME</label><input style={{ ...field, margin: "7px 0 14px" }} value={nickname} onChange={e=>setNickname(e.target.value)} maxLength={18} placeholder="Enter nickname" />
      <label style={muted}>YOUR AVATAR</label><div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "8px 0 16px" }}>{EMOJIS.map(x=><button key={x} onClick={()=>setEmoji(x)} style={{ padding: 9, borderRadius: 10, border: emoji===x?"3px solid #ffe52b":"1px solid #7654a8", background: "#29164c", fontSize: 23 }}>{x}</button>)}</div>
      {deviceMode === "create" ? <>
        <label style={muted}>ROUNDS: {rounds}</label><input type="range" min="1" max="5" value={rounds} onChange={e=>setRounds(Number(e.target.value))} style={{ width: "100%", accentColor: "#c7ff9b" }} />
        <label style={muted}>VOTING TIMER: {seconds}s</label><input type="range" min="20" max="120" step="10" value={seconds} onChange={e=>setSeconds(Number(e.target.value))} style={{ width: "100%", accentColor: "#c7ff9b", marginBottom: 18 }} />
        <button style={button} disabled={busy || !nickname.trim()} onClick={createRoom}>{busy?"BOOTING...":"BOOT UP PARTY ▶"}</button>
      </> : <>
        <input style={{ ...field, marginBottom: 10, textTransform: "uppercase" }} value={roomCode} onChange={e=>setRoomCode(e.target.value.toUpperCase())} maxLength={8} placeholder="PARTY CODE" />
        <button style={{ ...button, background: "#c7ff9b" }} disabled={busy || !nickname.trim() || !roomCode.trim()} onClick={joinRoom}>ENTER PARTY ▶</button>
      </>}
    </section> : room ? <>
      <section style={{ ...card, marginBottom: 14 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}><div><div style={muted}>PARTY CODE</div><strong style={{ fontSize: 28, letterSpacing: 4 }}>{room.code}</strong></div><button onClick={copyCode} style={{ ...button, width: "auto" }}>COPY</button></div><div style={{ marginTop: 12, color: "#c7ff9b", fontWeight: 900 }}>STATUS: {room.status.toUpperCase()} · ROUND {room.current_round}/{room.rounds}</div><p style={muted}>{message}</p><div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{orderedPlayers.map(p=><span key={p.user_id} style={{ background: "#302052", borderRadius: 20, padding: "7px 10px", fontSize: 13 }}>{p.emoji} {p.nickname}{p.user_id===room.host_id?" 👑":""}</span>)}</div></section>
      {room.status === "lobby" && <section style={card}><h2>WAITING ROOM</h2><p style={muted}>At least 2 players are required. The host starts the game.</p>{userId===room.host_id?<button style={button} disabled={busy || players.length<2} onClick={startGame}>START GAME ▶</button>:<p>Waiting for the host...</p>}</section>}
      {room.status === "game" && <section style={card}><h2>ROUND {room.current_round}</h2>{myTurn ? <><p style={{ color: "#c7ff9b" }}>IT'S YOUR TURN. DROP A STATEMENT.</p><textarea style={{ ...field, minHeight: 100, resize: "vertical" }} maxLength={240} value={statementText} onChange={e=>setStatementText(e.target.value)} placeholder="Share an achievement, embarrassing moment or wild incident..."/><button style={{ ...button, marginTop: 12 }} disabled={busy || !statementText.trim()} onClick={submitStatement}>SUBMIT STATEMENT</button></> : <p>Waiting for {orderedPlayers[room.turn_index]?.nickname || "the next player"} to submit...</p>}
        {activeStatement && <div style={{ marginTop: 22, paddingTop: 18, borderTop: "1px solid #7654a8" }}><div style={muted}>LATEST STATEMENT · {players.find(p=>p.user_id===activeStatement.player_id)?.nickname}</div><h3>{activeStatement.body}</h3>{activeStatement.status==="voting" && activeStatement.player_id!==userId && <><p style={muted}>RATE THIS STATEMENT</p><div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 5 }}>{VOTE_VALUES.map(v=><button key={v} disabled={busy} onClick={()=>voteStatement(activeStatement.id,v)} style={{ padding: "12px 2px", borderRadius: 9, border: 0, background: v>0?"#c7ff9b":v<0?"#ff8298":"#fff4d8", color: "#21133e", fontWeight: 900 }}>{v>0?`+${v}`:v}</button>)}</div></>}</div>}
      </section>}
      {room.status === "chaos" && <section style={card}><h2>⚡ CHAOS ROUND</h2><p style={muted}>Everyone submits first. Then everyone votes. Bonuses are added only after all votes are in.</p>{!hasSubmittedChaos ? <><select style={{ ...field, marginBottom: 10 }} value={chaosPrompt} onChange={e=>setChaosPrompt(e.target.value)}>{PROMPTS.map(p=><option key={p}>{p}</option>)}</select><textarea style={{ ...field, minHeight: 100 }} maxLength={500} value={chaosText} onChange={e=>setChaosText(e.target.value)} placeholder="Your chaotic response..."/><button style={{ ...button, marginTop: 10 }} disabled={busy || !chaosText.trim()} onClick={submitChaos}>SUBMIT CHAOS</button></> : <p>Response submitted. Waiting for everyone else...</p>}
        {allChaosSubmitted && chaos.map(c=><div key={c.id} style={{ borderTop: "1px solid #7654a8", paddingTop: 14, marginTop: 14 }}><div style={muted}>{players.find(p=>p.user_id===c.player_id)?.nickname} · {c.prompt}</div><h3>{c.body}</h3>{c.player_id!==userId && c.status==="voting" && <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 5 }}>{VOTE_VALUES.map(v=><button key={v} disabled={busy} onClick={()=>voteChaos(c.id,v)} style={{ padding: "10px 2px", borderRadius: 9, border: 0, background: v>0?"#c7ff9b":v<0?"#ff8298":"#fff4d8", color: "#21133e", fontWeight: 900 }}>{v>0?`+${v}`:v}</button>)}</div>}</div>)}{!allChaosSubmitted && <p style={muted}>Waiting for all players to submit ({chaos.length}/{players.length}).</p>}{allChaosClosed && <p style={{ color: "#c7ff9b" }}>All Chaos votes complete. Moving to final guesses...</p>}</section>}
      {room.status === "guess" && <section style={card}><h2>FINAL SCORE GUESS</h2><p style={muted}>Guess your own score before the reveal. Exact +500 · within 10 +350 · within 25 +200.</p>{!hasGuessed ? <><input style={{ ...field, marginBottom: 10 }} type="number" value={guessText} onChange={e=>setGuessText(e.target.value)} placeholder="Your score guess"/><input style={{ ...field, marginBottom: 10 }} value={lastWords} onChange={e=>setLastWords(e.target.value)} maxLength={140} placeholder="Last words (optional)"/><button style={button} disabled={busy || guessText==="" || !Number.isFinite(Number(guessText))} onClick={submitGuess}>LOCK MY GUESS</button></> : <p>Your guess is locked. Waiting for everyone else...</p>}</section>}
      {room.status === "reveal" && <section style={card}><h2>🏆 FINAL AURA BOARD</h2>{[...players].sort((a,b)=>(b.score+b.chaos_bonus+b.guess_bonus)-(a.score+a.chaos_bonus+a.guess_bonus)).map((p,i)=><div key={p.user_id} style={{ display: "flex", justifyContent: "space-between", gap: 12, borderBottom: "1px solid #7654a8", padding: "12px 0" }}><span>{i+1}. {p.emoji} {p.nickname}</span><strong>{p.score+p.chaos_bonus+p.guess_bonus}</strong></div>)}<h3>FINAL GUESSES</h3>{guesses.map(g=><p key={g.player_id}>{players.find(p=>p.user_id===g.player_id)?.nickname}: guessed {g.guess} {g.last_words?`— “${g.last_words}”`:""}</p>)}</section>}
      <button onClick={leaveRoom} onMouseEnter={playLeavePartySound} onPointerEnter={playLeavePartySound} onFocus={playLeavePartySound} disabled={busy} style={{ ...button, background: "#ff8298", marginTop: 14 }}>LEAVE PARTY</button>
    </> : null}
    <div style={{ textAlign: "center", color: "#8f78b7", fontSize: 10, marginTop: 20 }}>AURA CALCULATOR // WE EXIST FOR NO PURPOSE</div>
  </div></main>;
}


function Tetris() {
  const [blocks, setBlocks] = useState<number[][]>([]);
  useEffect(() => {
    const make = () => { const grid = Array.from({ length: 9 }, () => Array(12).fill(0)); for (let c = 0; c < 12; c++) { const h = Math.floor(Math.random() * 5) + 1; for (let r = 8; r >= 9 - h; r--) grid[r][c] = Math.random() > 0.55 ? 1 : 2; } setBlocks(grid); };
    make(); const timer = window.setInterval(make, 2400); return () => window.clearInterval(timer);
  }, []);
  return <div className="tetris-grid">{blocks.flatMap((row, r) => row.map((v, c) => <i key={`${r}-${c}`} className={v ? `filled f${v}` : ""} />))}</div>;
}
