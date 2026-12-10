import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import {
  Brain,
  Users,
  ShieldCheck,
  Keyboard,
  Cloud,
  Upload,
  MousePointerClick,
  Download,
  ArrowRight,
  Sparkles,
  Video,
  Zap,
  Target,
  Boxes,
  Command,
  Play,
  CheckCircle2,
  ChevronDown,
  Github,
  BookOpen,
  Mail,
  ShieldAlert,
  FileText,
  LifeBuoy,
  Heart,
} from "lucide-react";
import ThemeToggle from "../components/ThemeToggle";

function useRevealOnScroll() {
  useEffect(() => {
    const els = document.querySelectorAll(".reveal");
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-visible");
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function useMouseSpotlight(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const onMove = (e) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${e.clientX - r.left}px`);
        el.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    };
    el.addEventListener("mousemove", onMove);
    return () => {
      el.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
  }, [ref]);
}

function RotatingWord({ words }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((v) => (v + 1) % words.length), 2400);
    return () => clearInterval(id);
  }, [words.length]);
  const widest = words.reduce((a, b) => (a.length > b.length ? a : b));
  return (
    <span className="relative inline-block align-baseline">
      <span className="invisible" aria-hidden>
        {widest}
      </span>
      {words.map((w, idx) => (
        <span
          key={w}
          className={`absolute inset-0 transition-all duration-700 ease-out bg-gradient-to-r from-blue-600 via-violet-600 to-fuchsia-600 bg-clip-text text-transparent ${
            idx === i
              ? "opacity-100 translate-y-0 blur-0"
              : "opacity-0 translate-y-4 blur-sm"
          }`}
        >
          {w}
        </span>
      ))}
    </span>
  );
}

function CountUp({ to, suffix = "", duration = 1600 }) {
  const ref = useRef(null);
  const [val, setVal] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        const start = performance.now();
        const tick = (t) => {
          const p = Math.min(1, (t - start) / duration);
          const eased = 1 - Math.pow(1 - p, 3);
          setVal(to * eased);
          if (p < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        io.disconnect();
      },
      { threshold: 0.4 }
    );
    io.observe(node);
    return () => io.disconnect();
  }, [to, duration]);
  const display =
    to % 1 === 0 ? Math.round(val).toLocaleString() : val.toFixed(1);
  return (
    <span ref={ref}>
      {display}
      {suffix}
    </span>
  );
}

function TiltCard({ children, className = "" }) {
  const ref = useRef(null);
  const onMove = (e) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const rx = ((y - r.height / 2) / r.height) * -8;
    const ry = ((x - r.width / 2) / r.width) * 8;
    el.style.transform = `perspective(1000px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    el.style.setProperty("--mx", `${(x / r.width) * 100}%`);
    el.style.setProperty("--my", `${(y / r.height) * 100}%`);
  };
  const onLeave = () => {
    const el = ref.current;
    if (el) el.style.transform = "";
  };
  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      className={`tilt-card ${className}`}
    >
      {children}
    </div>
  );
}

const detections = [
  {
    x: 10,
    y: 28,
    w: 15,
    h: 56,
    label: "person",
    conf: 0.96,
    color: "#22d3ee",
    delay: 0,
  },
  {
    x: 32,
    y: 54,
    w: 28,
    h: 26,
    label: "car",
    conf: 0.93,
    color: "#a78bfa",
    delay: 1.6,
  },
  {
    x: 66,
    y: 16,
    w: 7,
    h: 22,
    label: "traffic_light",
    conf: 0.88,
    color: "#fbbf24",
    delay: 3.2,
  },
  {
    x: 76,
    y: 46,
    w: 18,
    h: 32,
    label: "bicycle",
    conf: 0.84,
    color: "#f472b6",
    delay: 4.8,
  },
  {
    x: 8,
    y: 80,
    w: 12,
    h: 14,
    label: "dog",
    conf: 0.91,
    color: "#34d399",
    delay: 6.4,
  },
];

function AnnotationDemo() {
  return (
    <div className="relative w-full aspect-[16/10] rounded-3xl overflow-hidden shadow-2xl shadow-blue-500/20 border border-white/10 bg-slate-950">
      <div className="absolute inset-0 bg-gradient-to-b from-indigo-950 via-purple-900 to-orange-900/50" />
      <div className="absolute top-6 right-20 w-40 h-40 bg-amber-300/40 blur-3xl rounded-full" />
      <div className="absolute top-8 right-24 w-20 h-20 bg-amber-200/70 blur-xl rounded-full" />
      <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent" />

      <div className="absolute bottom-[30%] inset-x-0 flex items-end gap-1 px-6 opacity-70">
        <div className="w-6 h-16 bg-slate-950 rounded-t-sm" />
        <div className="w-10 h-24 bg-slate-900 rounded-t-sm" />
        <div className="w-4 h-12 bg-slate-950 rounded-t-sm" />
        <div className="w-14 h-32 bg-slate-900 rounded-t-sm" />
        <div className="w-8 h-20 bg-slate-950 rounded-t-sm" />
        <div className="w-6 h-16 bg-slate-900 rounded-t-sm" />
        <div className="flex-1" />
        <div className="w-10 h-28 bg-slate-900 rounded-t-sm" />
        <div className="w-12 h-36 bg-slate-950 rounded-t-sm" />
        <div className="w-6 h-20 bg-slate-900 rounded-t-sm" />
        <div className="w-8 h-24 bg-slate-950 rounded-t-sm" />
      </div>

      <div className="absolute left-[11%] bottom-[16%] w-[13%] h-[50%]">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[58%] aspect-square rounded-full bg-gradient-to-b from-slate-600 to-slate-800" />
        <div className="absolute top-[22%] left-1/2 -translate-x-1/2 w-full h-[78%] rounded-t-[45%] bg-gradient-to-b from-slate-700 to-slate-900" />
      </div>
      <div className="absolute left-[33%] bottom-[22%] w-[26%] h-[22%] rounded-md bg-gradient-to-b from-slate-500 via-slate-700 to-slate-900 shadow-xl">
        <div className="absolute top-1 left-2 right-2 h-[45%] rounded-sm bg-slate-900/80 border-t border-slate-400/20" />
        <div className="absolute bottom-1 left-3 w-[18%] aspect-square rounded-full bg-slate-950" />
        <div className="absolute bottom-1 right-3 w-[18%] aspect-square rounded-full bg-slate-950" />
      </div>
      <div className="absolute left-[67%] top-[16%] w-[5%] h-[20%] rounded-sm bg-slate-800 shadow-lg">
        <div className="absolute top-[10%] left-1/2 -translate-x-1/2 w-[70%] aspect-square rounded-full bg-red-500/60" />
        <div className="absolute top-[40%] left-1/2 -translate-x-1/2 w-[70%] aspect-square rounded-full bg-amber-400/40" />
        <div className="absolute top-[70%] left-1/2 -translate-x-1/2 w-[70%] aspect-square rounded-full bg-emerald-500/40" />
      </div>
      <div className="absolute right-[8%] bottom-[22%] w-[16%] h-[30%]">
        <div className="absolute bottom-0 left-1/4 w-[45%] aspect-square rounded-full border-[3px] border-slate-700 bg-slate-900" />
        <div className="absolute bottom-0 right-0 w-[45%] aspect-square rounded-full border-[3px] border-slate-700 bg-slate-900" />
        <div className="absolute bottom-[25%] inset-x-2 h-[2px] bg-slate-600" />
      </div>
      <div className="absolute left-[10%] bottom-[6%] w-[10%] h-[12%] rounded-full bg-gradient-to-b from-slate-600 to-slate-800" />

      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute inset-x-0 h-[2px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_20px_rgba(34,211,238,0.8)] animate-scan" />
      </div>

      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full"
      >
        {detections.map((d) => {
          const perim = 2 * (d.w + d.h);
          return (
            <rect
              key={d.label}
              className="bbox"
              x={d.x}
              y={d.y}
              width={d.w}
              height={d.h}
              rx="0.4"
              stroke={d.color}
              vectorEffect="non-scaling-stroke"
              style={{
                "--box-perim": perim,
                animationDelay: `${d.delay}s`,
              }}
            />
          );
        })}
      </svg>

      {detections.map((d) => (
        <div
          key={`lbl-${d.label}`}
          className="absolute bbox-label flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-mono font-semibold text-slate-950 shadow-lg whitespace-nowrap"
          style={{
            left: `${d.x}%`,
            top: `calc(${d.y}% - 22px)`,
            background: d.color,
            animationDelay: `${d.delay}s`,
          }}
        >
          <span>{d.label}</span>
          <span className="opacity-60 font-normal">{d.conf.toFixed(2)}</span>
        </div>
      ))}

      <div className="absolute top-4 left-4 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/80 backdrop-blur-md border border-white/10 text-[10px] sm:text-xs font-mono text-white">
        <span className="pulse-dot w-1.5 h-1.5 rounded-full bg-red-500 text-red-500" />
        <span className="font-semibold tracking-wider">LIVE INFERENCE</span>
      </div>
      <div className="absolute top-4 right-4 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/80 backdrop-blur-md border border-white/10 text-[10px] sm:text-xs font-mono text-white">
        <Zap className="w-3 h-3 text-amber-400" />
        <span>YOLOv8x · 24ms</span>
      </div>
      <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-[10px] sm:text-xs font-mono text-white/80">
        <span className="px-2 py-1 rounded bg-slate-900/60 backdrop-blur-sm border border-white/10">
          frame_00147.jpg
        </span>
        <span className="px-2 py-1 rounded bg-slate-900/60 backdrop-blur-sm border border-white/10">
          <span className="text-emerald-400">5</span> detections ·{" "}
          <span className="text-cyan-400">mAP 0.89</span>
        </span>
      </div>
    </div>
  );
}

const capabilities = [
  {
    icon: Brain,
    title: "AI-Assisted Labeling",
    description:
      "Upload YOLO models for automatic pre-annotation. Reduce manual work with intelligent suggestions.",
    color: "violet",
    gradient: "from-violet-500 to-purple-600",
  },
  {
    icon: Users,
    title: "Team Workflow",
    description:
      "Role-based access control with smart task assignment. Distribute work efficiently across your team.",
    color: "blue",
    gradient: "from-blue-500 to-cyan-500",
  },
  {
    icon: ShieldCheck,
    title: "Quality Control",
    description:
      "Automated detection of blur, pixelation, and small objects. Maintain dataset quality standards.",
    color: "emerald",
    gradient: "from-emerald-500 to-teal-500",
  },
  {
    icon: Keyboard,
    title: "Efficient Interface",
    description:
      "Keyboard shortcuts, undo/redo, and auto-save. Designed for speed and productivity.",
    color: "amber",
    gradient: "from-amber-500 to-orange-500",
  },
  {
    icon: Cloud,
    title: "Cloud Integration",
    description:
      "Secure cloud storage with fast image delivery. Import directly from Google Drive.",
    color: "cyan",
    gradient: "from-cyan-500 to-sky-500",
  },
  {
    icon: Video,
    title: "Video Processing",
    description:
      "Extract frames from videos automatically. Run batch inference with your YOLO models.",
    color: "rose",
    gradient: "from-rose-500 to-pink-500",
  },
];

const workflowSteps = [
  {
    icon: Upload,
    step: "01",
    title: "Import",
    description:
      "Upload images or import from Google Drive. Organize into batches for structured workflows.",
    color: "from-violet-500 to-purple-600",
  },
  {
    icon: MousePointerClick,
    step: "02",
    title: "Annotate",
    description:
      "Draw bounding boxes with AI assistance. Review and refine annotations efficiently.",
    color: "from-blue-500 to-cyan-500",
  },
  {
    icon: Download,
    step: "03",
    title: "Export",
    description:
      "Export YOLO-format datasets ready for training. Maintain version control of your data.",
    color: "from-emerald-500 to-teal-500",
  },
];

const shortcuts = [
  { keys: ["B"], label: "Box tool" },
  { keys: ["V"], label: "Select" },
  { keys: ["Del"], label: "Delete annotation" },
  { keys: ["Ctrl", "Z"], label: "Undo" },
  { keys: ["Ctrl", "S"], label: "Save" },
  { keys: ["→"], label: "Next image" },
  { keys: ["←"], label: "Previous image" },
  { keys: ["Space"], label: "Pan canvas" },
];

function KeyCap({ children }) {
  return (
    <span className="inline-flex items-center justify-center min-w-[2rem] h-8 px-2 rounded-lg bg-gradient-to-b from-white to-slate-100 border border-slate-300 shadow-[0_2px_0_0_rgba(148,163,184,0.4),0_3px_6px_rgba(15,23,42,0.08)] font-mono text-xs font-semibold text-slate-800">
      {children}
    </span>
  );
}

export default function LandingPage() {
  useRevealOnScroll();
  const heroRef = useRef(null);
  useMouseSpotlight(heroRef);

  return (
    <div className="landing-page min-h-screen bg-slate-50 dark:bg-slate-950 overflow-x-hidden text-slate-900 dark:text-slate-100 transition-colors duration-500">
      <header className="fixed top-0 left-0 right-0 bg-white/70 dark:bg-slate-950/70 backdrop-blur-xl border-b border-slate-200/60 dark:border-slate-800/80 z-50 transition-colors duration-500">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative">
              <img
                src="/Drishti_logo.png"
                alt="Drishti"
                className="w-9 h-9 relative z-10"
              />
              <div className="absolute inset-0 bg-gradient-to-br from-blue-500 to-violet-500 opacity-40 blur-lg rounded-full" />
            </div>
            <span className="font-bold text-xl bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300 bg-clip-text text-transparent">
              Drishti
            </span>
          </div>
          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-400">
            <a
              href="#capabilities"
              className="hover:text-slate-900 dark:hover:text-white transition"
            >
              Capabilities
            </a>
            <a
              href="#workflow"
              className="hover:text-slate-900 dark:hover:text-white transition"
            >
              Workflow
            </a>
            <a
              href="#shortcuts"
              className="hover:text-slate-900 dark:hover:text-white transition"
            >
              Shortcuts
            </a>
            <Link
              to="/downloads"
              className="hover:text-slate-900 dark:hover:text-white transition"
            >
              Downloads
            </Link>
            <Link
              to="/docs"
              className="hover:text-slate-900 dark:hover:text-white transition"
            >
              Help
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              to="/login"
              className="relative overflow-hidden group px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-xl shadow-lg shadow-blue-500/25 hover:shadow-blue-500/50 transition-all duration-300 hover:-translate-y-0.5 animate-shine"
            >
              <span className="relative z-10 flex items-center gap-1.5">
                Sign In
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </Link>
          </div>
        </div>
      </header>

      <section
        ref={heroRef}
        className="relative pt-32 pb-20 px-6 overflow-hidden"
      >
        <div className="absolute inset-0 bg-grid-slate [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />
        <div className="spotlight" />
        <div className="absolute -top-40 -right-40 w-[500px] h-[500px] bg-gradient-to-br from-violet-300/40 to-purple-300/40 dark:from-violet-600/30 dark:to-purple-700/30 rounded-full blur-3xl animate-blob pointer-events-none" />
        <div className="absolute top-1/3 -left-40 w-[500px] h-[500px] bg-gradient-to-br from-blue-300/40 to-cyan-300/40 dark:from-blue-600/30 dark:to-cyan-700/30 rounded-full blur-3xl animate-blob animation-delay-2000 pointer-events-none" />
        <div className="absolute bottom-0 right-1/4 w-[400px] h-[400px] bg-gradient-to-br from-emerald-300/30 to-teal-300/30 dark:from-emerald-600/20 dark:to-teal-700/20 rounded-full blur-3xl animate-blob animation-delay-4000 pointer-events-none" />

        <div className="relative max-w-5xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/70 dark:bg-slate-900/70 backdrop-blur-md border border-slate-200 dark:border-slate-800 text-sm font-medium text-slate-700 dark:text-slate-300 mb-8 animate-fade-in-up shadow-sm">
            <span className="relative flex w-2 h-2">
              <span className="absolute inline-flex w-full h-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
              <span className="relative inline-flex w-2 h-2 rounded-full bg-emerald-500" />
            </span>
            <span>AI-Powered Annotation Platform</span>
            <Sparkles className="w-4 h-4 text-violet-500" />
          </div>

          <h1 className="text-5xl sm:text-6xl lg:text-7xl xl:text-8xl font-bold tracking-tight animate-fade-in-up animation-delay-100 leading-[1.05]">
            <span className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-600 dark:from-white dark:via-slate-200 dark:to-slate-400 bg-clip-text text-transparent">
              Annotate smarter.
            </span>
            <br />
            <span className="inline-flex items-baseline gap-4 flex-wrap justify-center">
              <span className="text-slate-400 dark:text-slate-500">Train</span>
              <RotatingWord
                words={["faster.", "cheaper.", "sharper.", "better."]}
              />
            </span>
          </h1>

          <p className="mt-8 text-lg sm:text-xl text-slate-600 dark:text-slate-400 max-w-2xl mx-auto leading-relaxed animate-fade-in-up animation-delay-200">
            Drishti streamlines object detection workflows with AI-assisted
            labeling, team collaboration, and automated quality assurance — so
            your models learn from cleaner data.
          </p>

          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4 animate-fade-in-up animation-delay-300">
            <Link
              to="/login"
              className="relative overflow-hidden group inline-flex items-center gap-2 px-8 py-4 text-base font-semibold text-white bg-gradient-to-r from-blue-600 via-violet-600 to-fuchsia-600 bg-[length:200%_200%] rounded-2xl transition-all duration-300 shadow-xl shadow-violet-500/30 hover:shadow-violet-500/60 hover:-translate-y-0.5 animate-gradient animate-shine"
            >
              <span className="relative z-10 flex items-center gap-2">
                Get Started
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </span>
            </Link>
            <a
              href="#demo"
              className="group inline-flex items-center gap-2 px-8 py-4 text-base font-semibold text-slate-700 dark:text-slate-200 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-2xl hover:border-slate-400 dark:hover:border-slate-600 hover:text-slate-900 dark:hover:text-white transition-all duration-300 hover:-translate-y-0.5 shadow-sm"
            >
              <Play className="w-4 h-4 fill-slate-700 dark:fill-slate-200 group-hover:fill-blue-600 group-hover:text-blue-600 dark:group-hover:fill-blue-400 dark:group-hover:text-blue-400 transition-colors" />
              See It In Action
            </a>
          </div>

          <div className="mt-20 grid grid-cols-3 max-w-3xl mx-auto gap-4 animate-fade-in-up animation-delay-500">
            {[
              { val: 10, suffix: "×", label: "Faster labeling" },
              { val: 99.2, suffix: "%", label: "QA pass rate" },
              { val: 24, suffix: "ms", label: "Inference latency" },
            ].map((s) => (
              <div
                key={s.label}
                className="relative p-6 rounded-2xl bg-white/60 dark:bg-slate-900/60 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/80 shadow-sm"
              >
                <div className="text-3xl sm:text-4xl font-bold bg-gradient-to-br from-blue-600 to-violet-600 dark:from-blue-400 dark:to-violet-400 bg-clip-text text-transparent">
                  <CountUp to={s.val} suffix={s.suffix} />
                </div>
                <div className="mt-1 text-sm text-slate-500 dark:text-slate-400 font-medium">
                  {s.label}
                </div>
              </div>
            ))}
          </div>
        </div>

        <a
          href="#demo"
          aria-label="Scroll down"
          className="absolute bottom-4 left-1/2 -translate-x-1/2 w-10 h-10 rounded-full bg-white/80 dark:bg-slate-900/80 backdrop-blur border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition animate-float"
        >
          <ChevronDown className="w-5 h-5" />
        </a>
      </section>

      <section id="demo" className="relative py-24 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="grid lg:grid-cols-5 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-2 reveal">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 text-xs font-semibold tracking-wide uppercase mb-4">
                <Target className="w-3.5 h-3.5" />
                Live Demo
              </div>
              <h2 className="text-4xl sm:text-5xl font-bold tracking-tight bg-gradient-to-br from-slate-900 to-slate-600 dark:from-white dark:to-slate-400 bg-clip-text text-transparent">
                Your model.
                <br />
                Our canvas.
              </h2>
              <p className="mt-6 text-lg text-slate-600 dark:text-slate-400 leading-relaxed">
                Bring your own YOLO weights and watch Drishti pre-label entire
                batches in seconds. Review, correct, and ship training-ready
                data.
              </p>
              <ul className="mt-8 space-y-3">
                {[
                  "Bring-your-own YOLOv5/v8/v11 models",
                  "Real-time confidence filtering",
                  "One-click accept or refine",
                  "Export in YOLO, COCO, or Pascal VOC",
                ].map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-3 text-slate-700 dark:text-slate-300"
                  >
                    <CheckCircle2 className="w-5 h-5 text-emerald-500 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="lg:col-span-3 reveal">
              <div className="relative">
                <div className="absolute -inset-4 bg-gradient-to-r from-blue-500/20 via-violet-500/20 to-fuchsia-500/20 dark:from-blue-500/30 dark:via-violet-500/30 dark:to-fuchsia-500/30 rounded-3xl blur-2xl" />
                <AnnotationDemo />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="capabilities" className="relative py-24 px-6">
        <div className="absolute inset-0 bg-dot-slate [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]" />
        <div className="relative max-w-6xl mx-auto">
          <div className="text-center mb-16 reveal">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 text-xs font-semibold tracking-wide uppercase mb-4">
              <Boxes className="w-3.5 h-3.5" />
              Capabilities
            </div>
            <h2 className="text-4xl sm:text-5xl font-bold tracking-tight bg-gradient-to-br from-slate-900 to-slate-600 dark:from-white dark:to-slate-400 bg-clip-text text-transparent">
              Everything, in one canvas
            </h2>
            <p className="mt-4 text-lg text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
              From import to export, every step is tuned for speed and dataset
              quality.
            </p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {capabilities.map((c, i) => (
              <div
                key={c.title}
                className="reveal"
                style={{ transitionDelay: `${i * 70}ms` }}
              >
                <TiltCard className="relative h-full bg-white/80 dark:bg-slate-900/60 backdrop-blur-md p-7 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-sm hover:shadow-2xl hover:shadow-slate-200 dark:hover:shadow-black/40 transition-all duration-300">
                  <div
                    className={`relative w-14 h-14 rounded-2xl bg-gradient-to-br ${c.gradient} flex items-center justify-center mb-5 shadow-lg`}
                  >
                    <c.icon className="w-7 h-7 text-white" />
                    <div
                      className={`absolute inset-0 rounded-2xl bg-gradient-to-br ${c.gradient} blur-xl opacity-40 -z-10`}
                    />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-2">
                    {c.title}
                  </h3>
                  <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed">
                    {c.description}
                  </p>
                </TiltCard>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        id="workflow"
        className="relative py-24 px-6 bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 transition-colors duration-500"
      >
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-16 reveal">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-semibold tracking-wide uppercase mb-4">
              <Zap className="w-3.5 h-3.5" />
              Workflow
            </div>
            <h2 className="text-4xl sm:text-5xl font-bold tracking-tight bg-gradient-to-br from-slate-900 to-slate-600 dark:from-white dark:to-slate-400 bg-clip-text text-transparent">
              Three steps, start to ship
            </h2>
            <p className="mt-4 text-lg text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
              A straightforward path from raw images to a training-ready
              dataset.
            </p>
          </div>

          <div className="relative grid md:grid-cols-3 gap-10 lg:gap-14">
            <div className="hidden md:block absolute top-12 left-[12%] right-[12%] h-0.5 bg-gradient-to-r from-violet-400 via-cyan-400 to-emerald-400 opacity-50" />

            {workflowSteps.map((step, index) => (
              <div
                key={step.title}
                className="reveal"
                style={{ transitionDelay: `${index * 120}ms` }}
              >
                <div className="text-center">
                  <div className="relative inline-block mb-6 group">
                    <div
                      className={`absolute inset-0 bg-gradient-to-br ${step.color} rounded-3xl blur-2xl opacity-50 group-hover:opacity-75 transition`}
                    />
                    <div
                      className={`relative inline-flex items-center justify-center w-24 h-24 rounded-3xl bg-gradient-to-br ${step.color} shadow-xl transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-6`}
                    >
                      <step.icon className="w-10 h-10 text-white" />
                    </div>
                    <span className="absolute -top-2 -right-2 w-9 h-9 rounded-2xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-bold flex items-center justify-center shadow-lg border border-slate-200 dark:border-slate-700">
                      {step.step}
                    </span>
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-3">
                    {step.title}
                  </h3>
                  <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed max-w-xs mx-auto">
                    {step.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="shortcuts" className="relative py-24 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 border border-slate-800 p-10 md:p-16 shadow-2xl reveal">
            <div className="absolute inset-0 bg-grid-slate opacity-[0.07]" />
            <div className="absolute -top-40 -right-40 w-96 h-96 bg-violet-600/30 rounded-full blur-3xl" />
            <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-blue-600/30 rounded-full blur-3xl" />

            <div className="relative grid lg:grid-cols-2 gap-12 items-center">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-amber-300 text-xs font-semibold tracking-wide uppercase mb-4">
                  <Command className="w-3.5 h-3.5" />
                  Keyboard-first
                </div>
                <h2 className="text-4xl sm:text-5xl font-bold tracking-tight text-white">
                  Built for speed,
                  <br />
                  <span className="bg-gradient-to-r from-amber-300 via-fuchsia-300 to-cyan-300 bg-clip-text text-transparent">
                    measured in keystrokes
                  </span>
                </h2>
                <p className="mt-6 text-lg text-slate-300 leading-relaxed">
                  Every common action has a shortcut. Hover any key below to see
                  what it does — no mouse required.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {shortcuts.map((s, i) => (
                  <div
                    key={s.label}
                    className="group relative flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 hover:border-white/20 transition-all hover:-translate-y-0.5"
                    style={{
                      animationDelay: `${i * 50}ms`,
                    }}
                  >
                    <div className="flex items-center gap-1.5">
                      {s.keys.map((k, idx) => (
                        <span key={idx} className="flex items-center gap-1.5">
                          <KeyCap>{k}</KeyCap>
                          {idx < s.keys.length - 1 && (
                            <span className="text-slate-500 text-xs">+</span>
                          )}
                        </span>
                      ))}
                    </div>
                    <span className="text-sm text-slate-400 group-hover:text-white transition-colors">
                      {s.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="relative py-24 px-6">
        <div className="max-w-4xl mx-auto">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-blue-600 via-violet-600 to-fuchsia-600 bg-[length:200%_200%] animate-gradient p-12 md:p-16 text-center shadow-2xl shadow-violet-500/40 reveal">
            <div className="absolute top-0 left-0 w-64 h-64 bg-white/10 rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
            <div className="absolute bottom-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-3xl translate-x-1/2 translate-y-1/2" />
            <div className="absolute inset-0 bg-grid-slate opacity-[0.08]" />

            <div className="relative z-10">
              <Sparkles className="w-8 h-8 text-white/90 mx-auto mb-4" />
              <h2 className="text-4xl sm:text-5xl font-bold text-white mb-4 tracking-tight">
                Ready to label smarter?
              </h2>
              <p className="text-lg text-white/80 mb-10 max-w-lg mx-auto">
                Sign in and start building datasets your models will love.
              </p>
              <Link
                to="/login"
                className="group inline-flex items-center gap-2 px-8 py-4 text-base font-semibold text-slate-900 bg-white rounded-2xl hover:bg-slate-50 transition-all duration-300 shadow-xl hover:-translate-y-0.5 animate-shine relative overflow-hidden"
              >
                <span className="relative z-10 flex items-center gap-2">
                  Sign In Now
                  <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                </span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="relative px-6 pt-20 pb-10 border-t border-slate-200/80 dark:border-slate-800 bg-white/50 dark:bg-slate-950/50 backdrop-blur-sm transition-colors duration-500 overflow-hidden">
        <div className="absolute inset-0 bg-grid-slate opacity-[0.4] [mask-image:radial-gradient(ellipse_at_top,black_10%,transparent_70%)] pointer-events-none" />
        <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-[600px] h-[300px] bg-gradient-to-b from-violet-300/20 to-transparent dark:from-violet-600/15 rounded-full blur-3xl pointer-events-none" />

        <div className="relative max-w-6xl mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-10 md:gap-8">
            <div className="col-span-2 md:col-span-1">
              <div className="flex items-center gap-3 mb-4">
                <div className="relative">
                  <img
                    src="/Drishti_logo.png"
                    alt="Drishti"
                    className="w-9 h-9 relative z-10"
                  />
                  <div className="absolute inset-0 bg-gradient-to-br from-blue-500 to-violet-500 opacity-40 blur-lg rounded-full" />
                </div>
                <span className="font-bold text-xl bg-gradient-to-r from-slate-900 to-slate-700 dark:from-white dark:to-slate-300 bg-clip-text text-transparent">
                  Drishti
                </span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xs">
                AI-assisted annotation platform for teams shipping production
                computer vision models.
              </p>
              <div className="mt-5 flex items-center gap-2">
                <ThemeToggle />
                <a
                  href="https://github.com"
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label="GitHub"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 bg-white/70 dark:border-slate-700 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-900 dark:hover:text-white transition-all duration-300 hover:-translate-y-0.5 shadow-sm"
                >
                  <Github className="w-4 h-4" />
                </a>
                <a
                  href="mailto:team@drishti.local"
                  aria-label="Email"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 bg-white/70 dark:border-slate-700 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-900 dark:hover:text-white transition-all duration-300 hover:-translate-y-0.5 shadow-sm"
                >
                  <Mail className="w-4 h-4" />
                </a>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold tracking-wider uppercase text-slate-500 dark:text-slate-500 mb-4">
                Product
              </h4>
              <ul className="space-y-3 text-sm">
                {[
                  { label: "Capabilities", href: "#capabilities" },
                  { label: "Live Demo", href: "#demo" },
                  { label: "Workflow", href: "#workflow" },
                  { label: "Shortcuts", href: "#shortcuts" },
                ].map((l) => (
                  <li key={l.label}>
                    <a
                      href={l.href}
                      className="group inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      <span className="w-0 group-hover:w-2 h-px bg-current transition-all duration-300" />
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-bold tracking-wider uppercase text-slate-500 dark:text-slate-500 mb-4">
                Resources
              </h4>
              <ul className="space-y-3 text-sm">
                {[
                  { label: "Documentation", href: "https://github.com/NotShrirang/drishti/tree/main/docs", icon: BookOpen },
                  { label: "Changelog", href: "https://github.com/NotShrirang/drishti/tree/main/CHANGELOG", icon: FileText },
                  { label: "Source", href: "https://github.com/NotShrirang/drishti", icon: Github },
                  { label: "Support", href: "mailto:shrirangmahajan123@gmail.com", icon: LifeBuoy },
                ].map((l) => (
                  <li key={l.label}>
                    <a
                      href={l.href}
                      className="group inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      <l.icon className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition-opacity" />
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-bold tracking-wider uppercase text-slate-500 dark:text-slate-500 mb-4">
                Legal
              </h4>
              <ul className="space-y-3 text-sm">
                {[
                  { label: "Privacy", href: "#", icon: ShieldAlert },
                  { label: "Terms", href: "#", icon: FileText },
                  { label: "Contact", href: "mailto:team@drishti.local", icon: Mail },
                ].map((l) => (
                  <li key={l.label}>
                    <a
                      href={l.href}
                      className="group inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      <l.icon className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition-opacity" />
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-14 pt-8 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p className="text-sm text-slate-500 dark:text-slate-500">
              © {new Date().getFullYear()} Drishti. Internal use only.
            </p>
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-500">
              Built with
              <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500 animate-float" />
              for computer vision teams.
            </p>
            <div className="inline-flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-500">
              <span className="relative flex w-2 h-2">
                <span className="absolute inline-flex w-full h-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                <span className="relative inline-flex w-2 h-2 rounded-full bg-emerald-500" />
              </span>
              All systems operational
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
