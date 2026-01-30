import { Link } from "react-router-dom";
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
} from "lucide-react";

const capabilities = [
  {
    icon: Brain,
    title: "AI-Assisted Labeling",
    description:
      "Upload YOLO models for automatic pre-annotation. Reduce manual work with intelligent suggestions.",
    color: "violet",
  },
  {
    icon: Users,
    title: "Team Workflow",
    description:
      "Role-based access control with smart task assignment. Distribute work efficiently across your team.",
    color: "blue",
  },
  {
    icon: ShieldCheck,
    title: "Quality Control",
    description:
      "Automated detection of blur, pixelation, and small objects. Maintain dataset quality standards.",
    color: "emerald",
  },
  {
    icon: Keyboard,
    title: "Efficient Interface",
    description:
      "Keyboard shortcuts, undo/redo, and auto-save. Designed for speed and productivity.",
    color: "amber",
  },
  {
    icon: Cloud,
    title: "Cloud Integration",
    description:
      "Secure cloud storage with fast image delivery. Import directly from Google Drive.",
    color: "cyan",
  },
  {
    icon: Video,
    title: "Video Processing",
    description:
      "Extract frames from videos automatically. Run batch inference with your YOLO models.",
    color: "rose",
  },
];

const colorClasses = {
  violet: {
    bg: "bg-violet-50",
    icon: "text-violet-600",
    border: "hover:border-violet-300",
    glow: "group-hover:shadow-violet-100",
  },
  blue: {
    bg: "bg-blue-50",
    icon: "text-blue-600",
    border: "hover:border-blue-300",
    glow: "group-hover:shadow-blue-100",
  },
  emerald: {
    bg: "bg-emerald-50",
    icon: "text-emerald-600",
    border: "hover:border-emerald-300",
    glow: "group-hover:shadow-emerald-100",
  },
  amber: {
    bg: "bg-amber-50",
    icon: "text-amber-600",
    border: "hover:border-amber-300",
    glow: "group-hover:shadow-amber-100",
  },
  cyan: {
    bg: "bg-cyan-50",
    icon: "text-cyan-600",
    border: "hover:border-cyan-300",
    glow: "group-hover:shadow-cyan-100",
  },
  rose: {
    bg: "bg-rose-50",
    icon: "text-rose-600",
    border: "hover:border-rose-300",
    glow: "group-hover:shadow-rose-100",
  },
};

const workflowSteps = [
  {
    icon: Upload,
    step: "1",
    title: "Import",
    description:
      "Upload images or import from Google Drive. Organize into batches for structured workflows.",
    color: "from-violet-500 to-purple-600",
  },
  {
    icon: MousePointerClick,
    step: "2",
    title: "Annotate",
    description:
      "Draw bounding boxes with AI assistance. Review and refine annotations efficiently.",
    color: "from-blue-500 to-cyan-500",
  },
  {
    icon: Download,
    step: "3",
    title: "Export",
    description:
      "Export YOLO-format datasets ready for training. Maintain version control of your data.",
    color: "from-emerald-500 to-teal-500",
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-slate-50 overflow-x-hidden">
      {/* Animated background elements */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-80 h-80 bg-gradient-to-br from-violet-200/40 to-purple-200/40 rounded-full blur-3xl animate-blob" />
        <div className="absolute top-1/3 -left-40 w-80 h-80 bg-gradient-to-br from-blue-200/40 to-cyan-200/40 rounded-full blur-3xl animate-blob animation-delay-2000" />
        <div className="absolute bottom-20 right-1/4 w-80 h-80 bg-gradient-to-br from-emerald-200/40 to-teal-200/40 rounded-full blur-3xl animate-blob animation-delay-4000" />
      </div>

      {/* Header */}
      <header className="fixed top-0 left-0 right-0 bg-white/70 backdrop-blur-md border-b border-slate-200/50 z-50">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative">
              <img
                src="/Drishti_logo.png"
                alt="Drishti Logo"
                className="w-9 h-9"
              />
              <div className="absolute inset-0 bg-blue-500/20 blur-lg rounded-full" />
            </div>
            <span className="font-bold text-xl bg-gradient-to-r from-slate-900 to-slate-700 bg-clip-text text-transparent">
              Drishti
            </span>
          </div>
          <Link
            to="/login"
            className="px-5 py-2.5 text-sm font-medium text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-xl hover:from-blue-700 hover:to-violet-700 transition-all duration-300 shadow-lg shadow-blue-500/25 hover:shadow-blue-500/40 hover:scale-105"
          >
            Sign In
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative pt-32 pb-24 px-6">
        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gradient-to-r from-violet-100 to-blue-100 text-sm font-medium text-violet-700 mb-8 animate-fade-in-up">
            <Sparkles className="w-4 h-4" />
            <span>AI-Powered Annotation Platform</span>
          </div>
          <h1 className="text-5xl sm:text-6xl lg:text-7xl font-bold tracking-tight animate-fade-in-up animation-delay-100">
            <span className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 bg-clip-text text-transparent">
              Data Annotation
            </span>
            <br />
            <span className="bg-gradient-to-r from-blue-600 via-violet-600 to-purple-600 bg-clip-text text-transparent">
              Made Simple
            </span>
          </h1>
          <p className="mt-8 text-lg sm:text-xl text-slate-600 max-w-2xl mx-auto leading-relaxed animate-fade-in-up animation-delay-200">
            Streamline your object detection workflow with AI-assisted labeling,
            team collaboration, and automated quality assurance.
          </p>
          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4 animate-fade-in-up animation-delay-300">
            <Link
              to="/login"
              className="group inline-flex items-center gap-2 px-8 py-4 text-base font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-2xl hover:from-blue-700 hover:to-violet-700 transition-all duration-300 shadow-xl shadow-blue-500/30 hover:shadow-blue-500/50 hover:scale-105"
            >
              Get Started
              <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>
        </div>
      </section>

      {/* Capabilities Section */}
      <section className="relative py-24 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold bg-gradient-to-r from-slate-900 to-slate-700 bg-clip-text text-transparent">
              Platform Capabilities
            </h2>
            <p className="mt-4 text-lg text-slate-600 max-w-xl mx-auto">
              Everything you need to create high-quality training datasets
              efficiently.
            </p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {capabilities.map((capability, index) => {
              const colors = colorClasses[capability.color];
              return (
                <div
                  key={capability.title}
                  className={`group bg-white/80 backdrop-blur-sm p-6 rounded-2xl border border-slate-200/80 ${colors.border} hover:shadow-xl ${colors.glow} transition-all duration-300 hover:-translate-y-1 animate-fade-in-up`}
                  style={{ animationDelay: `${index * 100}ms` }}
                >
                  <div
                    className={`w-12 h-12 rounded-xl ${colors.bg} flex items-center justify-center mb-4 group-hover:scale-110 transition-transform duration-300`}
                  >
                    <capability.icon className={`w-6 h-6 ${colors.icon}`} />
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900 mb-2">
                    {capability.title}
                  </h3>
                  <p className="text-slate-600 text-sm leading-relaxed">
                    {capability.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Workflow Section */}
      <section className="relative py-24 px-6 bg-gradient-to-b from-slate-50/50 to-white">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold bg-gradient-to-r from-slate-900 to-slate-700 bg-clip-text text-transparent">
              How It Works
            </h2>
            <p className="mt-4 text-lg text-slate-600 max-w-xl mx-auto">
              A straightforward workflow from raw images to training-ready
              datasets.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-8 lg:gap-12">
            {workflowSteps.map((step, index) => (
              <div
                key={step.title}
                className="relative animate-fade-in-up"
                style={{ animationDelay: `${index * 150}ms` }}
              >
                {/* Connector line */}
                {index < workflowSteps.length - 1 && (
                  <div className="hidden md:block absolute top-12 left-[calc(50%+50px)] w-[calc(100%-100px)] h-1 bg-gradient-to-r from-slate-200 to-slate-300 rounded-full" />
                )}
                <div className="text-center">
                  <div
                    className={`relative inline-flex items-center justify-center w-24 h-24 rounded-2xl bg-gradient-to-br ${step.color} mb-6 shadow-lg group hover:scale-110 transition-transform duration-300`}
                  >
                    <step.icon className="w-10 h-10 text-white" />
                    <span className="absolute -top-2 -right-2 w-8 h-8 rounded-xl bg-white text-slate-900 text-sm font-bold flex items-center justify-center shadow-md">
                      {step.step}
                    </span>
                  </div>
                  <h3 className="text-xl font-semibold text-slate-900 mb-3">
                    {step.title}
                  </h3>
                  <p className="text-slate-600 text-sm leading-relaxed">
                    {step.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="relative py-24 px-6">
        <div className="max-w-4xl mx-auto">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-blue-600 via-violet-600 to-purple-600 p-12 text-center shadow-2xl">
            {/* Decorative elements */}
            <div className="absolute top-0 left-0 w-40 h-40 bg-white/10 rounded-full blur-2xl -translate-x-1/2 -translate-y-1/2" />
            <div className="absolute bottom-0 right-0 w-40 h-40 bg-white/10 rounded-full blur-2xl translate-x-1/2 translate-y-1/2" />

            <div className="relative z-10">
              <h2 className="text-3xl sm:text-4xl font-bold text-white mb-4">
                Ready to Get Started?
              </h2>
              <p className="text-lg text-white/80 mb-8 max-w-lg mx-auto">
                Sign in to access the annotation platform and start creating
                high-quality datasets.
              </p>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 px-8 py-4 text-base font-semibold text-slate-900 bg-white rounded-2xl hover:bg-slate-50 transition-all duration-300 shadow-xl hover:scale-105"
              >
                Sign In Now
                <ArrowRight className="w-5 h-5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-8 px-6 border-t border-slate-200/50 bg-white/50 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <img
              src="/Drishti_logo.png"
              alt="Drishti Logo"
              className="w-6 h-6"
            />
            <span className="font-semibold text-slate-700">Drishti</span>
          </div>
          <p className="text-sm text-slate-500">
            © {new Date().getFullYear()} Drishti. Internal use only.
          </p>
        </div>
      </footer>
    </div>
  );
}
