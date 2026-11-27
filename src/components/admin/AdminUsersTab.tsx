"use client";

import { useEffect, useState, useCallback } from "react";
import {
  Users,
  UserPlus,
  Shield,
  User as UserIcon,
  Trash2,
  Loader2,
  Lock,
  Unlock,
  KeyRound,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

interface UserRecord {
  id: string;
  username: string;
  email: string;
  role: "ADMIN" | "CLIENT";
  isActive: boolean;
  createdAt: string;
}

export default function AdminUsersTab({ currentUserId }: { currentUserId?: string }) {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Form tạo tài khoản mới
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"CLIENT" | "ADMIN">("CLIENT");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { credentials: "include" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi tải danh sách tài khoản");
      setUsers(data.users || []);
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setCreating(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username, email, password, role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể tạo tài khoản");

      setUsers((prev) => [data.user, ...prev]);
      setUsername("");
      setEmail("");
      setPassword("");
      setRole("CLIENT");
      setFeedback({ type: "success", text: `Đã tạo tài khoản "${data.user.username}" (${data.user.role}).` });
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateUser = async (
    id: string,
    payload: { role?: "ADMIN" | "CLIENT"; isActive?: boolean; password?: string },
    successText: string
  ) => {
    setFeedback(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể cập nhật tài khoản");

      setUsers((prev) => prev.map((u) => (u.id === id ? data.user : u)));
      setFeedback({ type: "success", text: successText });
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (u: UserRecord) => {
    const newPass = window.prompt(`Nhập mật khẩu mới cho "${u.username}" (tối thiểu 6 ký tự):`);
    if (!newPass) return;
    if (newPass.length < 6) {
      setFeedback({ type: "error", text: "Mật khẩu mới phải có ít nhất 6 ký tự." });
      return;
    }
    await handleUpdateUser(u.id, { password: newPass }, `Đã đổi mật khẩu cho "${u.username}".`);
  };

  const handleDelete = async (u: UserRecord) => {
    if (!window.confirm(`Bạn có chắc muốn xóa tài khoản "${u.username}"?`)) return;
    setFeedback(null);
    setBusyId(u.id);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể xóa tài khoản");

      setUsers((prev) => prev.filter((item) => item.id !== u.id));
      setFeedback({ type: "success", text: `Đã xóa tài khoản "${u.username}".` });
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-center gap-2 ${
            feedback.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
              : "bg-red-500/10 border-red-500/30 text-red-400"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Tạo tài khoản mới */}
      <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 sm:p-6">
        <h2 className="text-base font-bold mb-1 flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-blue-400" />
          <span>Tạo tài khoản & Phân quyền</span>
        </h2>
        <p className="text-xs text-neutral-400 mb-4">
          Tài khoản <strong className="text-white">ADMIN</strong> mặc định có cả quyền quản trị lẫn xem Client. Tài khoản{" "}
          <strong className="text-white">CLIENT</strong> chỉ được đăng nhập và xem nội dung ở trang chính.
        </p>

        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            required
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="px-3.5 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
          />
          <input
            type="email"
            required
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="px-3.5 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="Mật khẩu (>= 6 ký tự)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="px-3.5 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as "CLIENT" | "ADMIN")}
            className="px-3.5 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-sm text-white focus:outline-none focus:border-blue-500"
          >
            <option value="CLIENT">CLIENT (Chỉ xem)</option>
            <option value="ADMIN">ADMIN (Quản trị + Client)</option>
          </select>
          <button
            type="submit"
            disabled={creating}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold rounded-xl text-sm flex items-center justify-center gap-2 transition"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
            <span>Thêm tài khoản</span>
          </button>
        </form>
      </div>

      {/* Danh sách tài khoản */}
      <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold flex items-center gap-2">
            <Users className="w-5 h-5 text-neutral-300" />
            <span>Danh sách tài khoản ({users.length})</span>
          </h3>
        </div>

        {loading ? (
          <div className="py-12 flex items-center justify-center text-neutral-400 gap-2 text-sm">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Đang tải danh sách...</span>
          </div>
        ) : users.length === 0 ? (
          <p className="text-sm text-neutral-500 py-8 text-center">Chưa có tài khoản nào.</p>
        ) : (
          <div className="divide-y divide-neutral-800">
            {users.map((u) => {
              const isSelf = u.id === currentUserId;
              const isBusy = busyId === u.id;

              return (
                <div
                  key={u.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-white">{u.username}</span>
                      {isSelf && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-neutral-300 border border-white/15">
                          Bạn
                        </span>
                      )}
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold inline-flex items-center gap-1 border ${
                          u.role === "ADMIN"
                            ? "bg-blue-500/15 text-blue-300 border-blue-500/30"
                            : "bg-neutral-800 text-neutral-300 border-neutral-700"
                        }`}
                      >
                        {u.role === "ADMIN" ? <Shield className="w-3 h-3" /> : <UserIcon className="w-3 h-3" />}
                        {u.role === "ADMIN" ? "ADMIN + CLIENT" : "CLIENT"}
                      </span>
                      {!u.isActive && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/30 font-semibold">
                          Đã khóa
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-neutral-400 truncate mt-0.5">{u.email}</p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      disabled={isSelf || isBusy}
                      value={u.role}
                      onChange={(e) =>
                        handleUpdateUser(
                          u.id,
                          { role: e.target.value as "ADMIN" | "CLIENT" },
                          `Đã đổi quyền "${u.username}" thành ${e.target.value}.`
                        )
                      }
                      className="px-2.5 py-1.5 bg-neutral-800 border border-neutral-700 rounded-lg text-xs text-white disabled:opacity-40 focus:outline-none focus:border-blue-500"
                    >
                      <option value="CLIENT">CLIENT</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>

                    <button
                      type="button"
                      disabled={isSelf || isBusy}
                      onClick={() =>
                        handleUpdateUser(
                          u.id,
                          { isActive: !u.isActive },
                          u.isActive
                            ? `Đã khóa tài khoản "${u.username}".`
                            : `Đã mở khóa tài khoản "${u.username}".`
                        )
                      }
                      title={u.isActive ? "Khóa tài khoản" : "Mở khóa tài khoản"}
                      className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-neutral-200 disabled:opacity-40 inline-flex items-center gap-1 transition"
                    >
                      {u.isActive ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      <span>{u.isActive ? "Khóa" : "Mở"}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleResetPassword(u)}
                      title="Đổi mật khẩu"
                      className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-neutral-200 disabled:opacity-40 inline-flex items-center gap-1 transition"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Đổi MK</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSelf || isBusy}
                      onClick={() => handleDelete(u)}
                      title="Xóa tài khoản"
                      className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 disabled:opacity-30 transition"
                    >
                      {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
