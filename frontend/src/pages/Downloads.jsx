import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  Download,
  Monitor,
  Smartphone,
  Terminal,
} from "lucide-react";
import { downloadsAPI } from "../services/api";
import {
  OS_LABELS,
  detectArm,
  detectPlatform,
  formatSize,
} from "../utils/platform";

// What each installer is, in words a user understands. "kind" comes from /api/downloads/.
const DESKTOP_KINDS = {
  setup: {
    title: "Windows installer",
    hint: "Recommended. Windows 10 and 11, 64-bit. No admin rights needed.",
  },
  zip: {
    title: "Windows portable zip",
    hint: "No install. Unpack the zip and run the app from the folder.",
  },
  deb: {
    title: "Ubuntu and Debian package (.deb)",
    hint: "Recommended for Ubuntu, Debian, Linux Mint and Pop!_OS. 64-bit.",
  },
  tar: {
    title: "Other Linux (.tar.gz)",
    hint: "For Fedora, Arch and any other 64-bit distro. Unpack and run install.sh.",
  },
};

function DownloadButton({ file, primary = false, children }) {
  return (
    <a
      href={file.url}
      download={file.name}
      className={`inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors ${
        primary
          ? "bg-blue-600 hover:bg-blue-700 text-white px-5 py-3"
          : "bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 px-3 py-2 text-sm"
      }`}
    >
      <Download className={primary ? "w-5 h-5" : "w-4 h-4"} />
      <span>{children || "Download"}</span>
    </a>
  );
}

function FileRow({ title, hint, file, highlight }) {
  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-lg border ${
        highlight ? "border-blue-300 bg-blue-50" : "border-slate-200"
      }`}
    >
      <div className="flex-1 min-w-0">
        <p className="font-medium text-slate-800">
          {title}
          {highlight && (
            <span className="ml-2 text-xs font-semibold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">
              For this device
            </span>
          )}
        </p>
        <p className="text-sm text-slate-500">{hint}</p>
        <p className="text-xs text-slate-400 mt-0.5 break-all">
          {file.name} ·{" "}
          <span className="whitespace-nowrap">{formatSize(file.size)}</span>
        </p>
      </div>
      <DownloadButton file={file} />
    </div>
  );
}

function Steps({ items }) {
  return (
    <ol className="list-decimal list-outside ml-5 space-y-1 text-sm text-slate-600">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ol>
  );
}

function Code({ children }) {
  return (
    <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-[0.85em] break-all">
      {children}
    </code>
  );
}

// "first" moves the card of the user's own system to the front of the grid.
function PlatformCard({ icon: Icon, title, version, guide, first, children }) {
  return (
    <section
      className={`bg-white rounded-xl shadow-sm border border-slate-200 p-5 ${
        first ? "order-first" : ""
      }`}
    >
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2.5 rounded-lg bg-blue-100">
          <Icon className="w-5 h-5 text-blue-600" />
        </div>
        <div className="flex-1">
          <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
          {version && (
            <p className="text-sm text-slate-500">Version {version}</p>
          )}
        </div>
        {guide && (
          <Link
            to={guide}
            className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800"
          >
            <BookOpen className="w-4 h-4" />
            <span>Full guide</span>
          </Link>
        )}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function NotPublished({ what, failed }) {
  if (failed) {
    return (
      <p className="text-sm text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
        The download list did not load. Reload the page.
      </p>
    );
  }
  return (
    <p className="text-sm text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
      {what} is not published on this server yet. Ask your admin.
    </p>
  );
}

function ServerAddress() {
  const address = window.location.origin;
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be blocked (plain http, old browser). The text is selectable.
    }
  };

  return (
    <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
      <h2 className="text-lg font-semibold text-slate-800">Server address</h2>
      <p className="text-sm text-slate-500 mt-1">
        The apps ask for this once, on the sign-in screen. Type it exactly as
        shown, then sign in with the same username and password as on this
        website.
      </p>
      <div className="mt-3 flex items-center gap-2">
        <code className="flex-1 min-w-0 px-3 py-2.5 rounded-lg bg-slate-900 text-slate-100 text-sm break-all select-all">
          {address}
        </code>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm text-slate-700"
        >
          {copied ? (
            <Check className="w-4 h-4 text-green-600" />
          ) : (
            <Copy className="w-4 h-4" />
          )}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <p className="text-xs text-slate-500 mt-2">
        In both apps the field is hidden at first. Click <b>Advanced</b> on the
        sign-in screen to see it. Keep the{" "}
        <b>{window.location.protocol}//</b> at the start.
      </p>
    </section>
  );
}

export default function Downloads() {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const platform = useMemo(() => detectPlatform(), []);
  const [isArm, setIsArm] = useState(platform.arm);

  useEffect(() => {
    downloadsAPI
      .get()
      .then((response) => setData(response.data))
      .catch(() => setFailed(true))
      .finally(() => setIsLoading(false));
    detectArm().then((arm) => {
      if (arm !== null) setIsArm(arm);
    });
  }, []);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[50vh]">
        <div className="w-8 h-8 border-3 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }

  const desktop = data?.desktop || null;
  const android = data?.android?.file ? data.android : null;
  const byKind = (kind) => desktop?.files.find((f) => f.kind === kind);
  const windowsFiles = desktop?.files.filter((f) => f.os === "windows") || [];
  const linuxFiles = desktop?.files.filter((f) => f.os === "linux") || [];

  // The one installer we suggest first for this device.
  let recommended = null;
  if (platform.os === "windows") {
    recommended = byKind("setup") || byKind("zip");
  } else if (platform.os === "linux") {
    // A browser rarely says which distro it runs on. The .deb covers most office PCs, so it
    // is the first choice unless the browser names a distro we know is not Debian based.
    recommended = byKind("deb") || byKind("tar");
  } else if (platform.os === "android") {
    recommended = android?.file || null;
  }
  const recommendedKind =
    platform.os === "android" ? "apk" : recommended?.kind || null;
  const osName = OS_LABELS[platform.os];
  const noAppForOs = ["macos", "ios", "chromeos"].includes(platform.os);

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Downloads</h1>
        <p className="text-slate-500 mt-1">
          Get the Drishti apps for your computer and your Android phone
        </p>
      </div>

      {failed && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">
          Could not load the download list. Check your network and reload the
          page.
        </div>
      )}

      {/* The suggestion for this device */}
      {!failed && (
        <section className="mb-6 bg-white rounded-xl shadow-sm border border-slate-200 p-6">
          <p className="text-sm text-slate-500">
            {platform.os === "unknown"
              ? "We could not tell which system you use."
              : `It looks like you are on ${osName}.`}
          </p>
          {recommended ? (
            <>
              <h2 className="text-xl font-semibold text-slate-800 mt-1">
                {platform.os === "android"
                  ? `Drishti for Android ${android.version}`
                  : `Drishti Desktop ${desktop.version} for ${osName}`}
              </h2>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <DownloadButton file={recommended} primary>
                  Download for {osName}
                </DownloadButton>
                <span className="text-sm text-slate-500 break-all">
                  {recommended.name} · {formatSize(recommended.size)}
                </span>
              </div>
              {platform.os === "linux" && (
                <p className="text-sm text-slate-500 mt-3">
                  This is the package for Ubuntu and Debian.{" "}
                  {platform.debLike
                    ? ""
                    : "On Fedora, Arch or another distro, take the .tar.gz below."}
                </p>
              )}
              {isArm && platform.os !== "android" && (
                <p className="mt-3 flex items-start gap-2 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>
                    This computer seems to have an ARM processor. The desktop
                    app is built for 64-bit Intel and AMD processors (x86_64),
                    so it may not run here. The web app works on every
                    computer.
                  </span>
                </p>
              )}
            </>
          ) : (
            <p className="text-slate-700 mt-1">
              {noAppForOs
                ? `There is no Drishti app for ${osName}. Use the web app in this browser instead. The apps below are for Windows, Linux and Android.`
                : platform.os === "unknown"
                  ? "Pick your system from the list below."
                  : `The app for ${osName} is not published on this server yet. Ask your admin.`}
            </p>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <PlatformCard
          icon={Monitor}
          title="Windows"
          first={platform.os === "windows"}
          version={windowsFiles.length ? desktop.version : null}
          guide="/docs/install-windows"
        >
          {windowsFiles.length ? (
            <>
              {windowsFiles.map((file) => (
                <FileRow
                  key={file.name}
                  file={file}
                  highlight={recommendedKind === file.kind}
                  {...DESKTOP_KINDS[file.kind]}
                />
              ))}
              <Steps
                items={[
                  "Download the installer and open it.",
                  <>
                    If Windows shows &quot;Windows protected your PC&quot;,
                    click <b>More info</b>, then <b>Run anyway</b>.
                  </>,
                  "Follow the installer. Then start Drishti from the Start menu.",
                  "Type the server address from this page and sign in.",
                ]}
              />
            </>
          ) : (
            <NotPublished what="The Windows app" failed={failed} />
          )}
        </PlatformCard>

        <PlatformCard
          icon={Terminal}
          title="Linux"
          first={platform.os === "linux"}
          version={linuxFiles.length ? desktop.version : null}
          guide="/docs/install-linux"
        >
          {linuxFiles.length ? (
            <>
              {linuxFiles.map((file) => (
                <FileRow
                  key={file.name}
                  file={file}
                  highlight={recommendedKind === file.kind}
                  {...DESKTOP_KINDS[file.kind]}
                />
              ))}
              <Steps
                items={[
                  <>
                    Ubuntu and Debian: open a terminal in the download folder
                    and run{" "}
                    <Code>
                      sudo apt install ./
                      {byKind("deb")?.name || "drishti-desktop_VERSION_amd64.deb"}
                    </Code>
                  </>,
                  <>
                    Other distros: unpack the .tar.gz, then run{" "}
                    <Code>./install.sh</Code> inside the unpacked folder.
                  </>,
                  "Start Drishti from the app menu.",
                  "Type the server address from this page and sign in.",
                ]}
              />
            </>
          ) : (
            <NotPublished what="The Linux app" failed={failed} />
          )}
        </PlatformCard>

        <PlatformCard
          icon={Smartphone}
          title="Android"
          first={platform.os === "android"}
          version={android?.version}
          guide="/docs/install-android"
        >
          {android ? (
            <>
              <FileRow
                file={android.file}
                highlight={recommendedKind === "apk"}
                title="Android app (.apk)"
                hint="For Android phones and tablets. Android 7.0 or newer."
              />
              <Steps
                items={[
                  <>
                    Open this page on the phone:{" "}
                    <Code>{window.location.origin}/downloads</Code>
                  </>,
                  "Download the .apk and open it from the notification or the Downloads folder.",
                  <>
                    Android asks to allow installs from your browser. Tap{" "}
                    <b>Settings</b>, turn on <b>Allow from this source</b>, go
                    back and tap <b>Install</b>.
                  </>,
                  <>
                    Open Drishti, tap <b>Advanced</b>, type the server address
                    from this page and sign in.
                  </>,
                ]}
              />
              <p className="text-xs text-slate-500">
                The Android app does not update itself. To update, download the
                new .apk here and install it over the old one. Your work stays.
              </p>
            </>
          ) : (
            <NotPublished what="The Android app" failed={failed} />
          )}
        </PlatformCard>

        <ServerAddress />
      </div>

      {desktop?.notes && (
        <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 mb-6">
          <h2 className="text-lg font-semibold text-slate-800">
            New in Drishti Desktop {desktop.version}
          </h2>
          {desktop.released && (
            <p className="text-sm text-slate-500">
              Released{" "}
              {new Date(desktop.released).toLocaleDateString(undefined, {
                year: "numeric",
                month: "short",
                day: "numeric",
              })}
            </p>
          )}
          <ul className="list-disc list-outside ml-5 mt-3 space-y-1 text-sm text-slate-600">
            {desktop.notes
              .split("\n")
              .filter((line) => line.trim())
              .map((line, i) => (
                <li key={i}>{line}</li>
              ))}
          </ul>
          <p className="text-xs text-slate-500 mt-3">
            Installed desktop apps update themselves. You only need this page
            for a first install.
          </p>
        </section>
      )}

      <p className="text-sm text-slate-500">
        Need help? Read the{" "}
        <Link to="/docs" className="text-blue-600 hover:text-blue-800">
          Help pages
        </Link>
        . They cover installing, signing in, annotating and working offline.
      </p>
    </div>
  );
}
