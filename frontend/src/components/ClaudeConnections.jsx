import { useCallback, useEffect, useState } from "react";
import { Bot, CheckCircle, Copy, Loader2, XCircle } from "lucide-react";
import { mcpAPI } from "../services/api";

function when(value) {
  return value ? new Date(value).toLocaleString() : "never";
}

// Profile page: the Claude apps connected to Drishti through the MCP server, the last
// tool calls, and a button to end a connection. Only for admins.
export default function ClaudeConnections() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await mcpAPI.connections();
      setData(res.data);
      setError("");
    } catch (e) {
      setError(e.response?.data?.error || "Could not load the Claude connections.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const revoke = async (id) => {
    setBusy(id);
    try {
      await mcpAPI.revoke(id);
      await load();
    } catch (e) {
      setError(e.response?.data?.error || "Could not end the connection.");
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.connect_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // The address stays visible to copy by hand.
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
      <div className="flex items-center gap-3 mb-6 pb-6 border-b border-slate-100">
        <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
          <Bot className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-slate-800">Claude connections</h3>
          <p className="text-sm text-slate-500">
            Claude can read Drishti and start crop jobs, training runs and AI admin checks as you. It
            can not delete anything.
          </p>
        </div>
      </div>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {!data && !error && <Loader2 className="w-5 h-5 animate-spin text-slate-400" />}

      {data && (
        <div className="space-y-6">
          {data.connect_url ? (
            <div>
              <p className="text-sm text-slate-600 mb-2">
                To connect, add a custom connector in Claude with this address, then sign in with
                your Drishti account:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-sm bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 break-all">
                  {data.connect_url}
                </code>
                <button
                  onClick={copy}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-slate-300 hover:bg-slate-50"
                >
                  <Copy className="w-4 h-4" />
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">The MCP server is not set up on this server yet.</p>
          )}

          <div>
            <h4 className="text-sm font-semibold text-slate-700 mb-2">Connected</h4>
            {data.connections.length === 0 ? (
              <p className="text-sm text-slate-500">No Claude app is connected.</p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {data.connections.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-slate-800 truncate">
                        {c.client || "MCP client"}
                        {!c.mine && <span className="text-slate-500 font-normal"> ({c.user})</span>}
                      </div>
                      <div className="text-xs text-slate-500">
                        Connected {when(c.created_at)}, last used {when(c.last_used_at)}
                      </div>
                    </div>
                    <button
                      onClick={() => revoke(c.id)}
                      disabled={busy === c.id}
                      className="px-3 py-1.5 text-sm rounded-lg border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      {busy === c.id ? "Ending..." : "End connection"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h4 className="text-sm font-semibold text-slate-700 mb-2">Recent tool calls</h4>
            {data.calls.length === 0 ? (
              <p className="text-sm text-slate-500">No calls yet.</p>
            ) : (
              <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {data.calls.map((c) => (
                      <tr key={c.id} title={c.error || JSON.stringify(c.arguments)}>
                        <td className="px-3 py-1.5 w-6">
                          {c.ok ? (
                            <CheckCircle className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <XCircle className="w-4 h-4 text-red-600" />
                          )}
                        </td>
                        <td className="px-2 py-1.5 font-mono text-slate-800">{c.tool}</td>
                        <td className="px-2 py-1.5 text-slate-500">{c.user}</td>
                        <td className="px-3 py-1.5 text-right text-slate-500 whitespace-nowrap">
                          {when(c.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
