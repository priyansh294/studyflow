import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Trophy,
  Users,
  UserPlus,
  Plus,
  Copy,
  Check,
  LogOut,
  Trash2,
  Timer,
  KeyRound,
} from 'lucide-react';
import { api } from '../api/client.js';
import { useToast } from '../components/Toast.jsx';
import { Modal } from '../components/Modal.jsx';
import { ProgressBar } from '../components/ProgressBar.jsx';
import { formatHours, getTodayISO } from '../utils/format.js';

function getInitials(name) {
  return String(name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function RankBadge({ rank }) {
  if (rank === 1) {
    return (
      <span className="h-8 w-8 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-xs font-extrabold flex items-center justify-center shrink-0">
        #1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="h-8 w-8 rounded-full bg-slate-200 border border-slate-300 text-slate-700 text-xs font-extrabold flex items-center justify-center shrink-0">
        #2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="h-8 w-8 rounded-full bg-orange-100 border border-orange-300 text-orange-800 text-xs font-extrabold flex items-center justify-center shrink-0">
        #3
      </span>
    );
  }
  return (
    <span className="h-8 w-8 rounded-full bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0">
      #{rank}
    </span>
  );
}

export function FriendsPage() {
  const { toast } = useToast();
  const today = getTodayISO();

  const [period, setPeriod] = useState('weekly'); // 'weekly' | 'monthly' | 'all'
  const [scope, setScope] = useState('friends'); // 'friends' | 'room'
  const [selectedRoomId, setSelectedRoomId] = useState(null);

  const [leaderboard, setLeaderboard] = useState(null);
  const [friends, setFriends] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);

  // Forms / modals
  const [friendEmail, setFriendEmail] = useState('');
  const [addingFriend, setAddingFriend] = useState(false);

  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [joinRoomOpen, setJoinRoomOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState('');

  const loadMeta = useCallback(async () => {
    try {
      const [frRes, rmRes] = await Promise.all([
        api.get('/friends/list'),
        api.get('/friends/rooms'),
      ]);
      setFriends(frRes.friends || []);
      setRooms(rmRes.rooms || []);
      setSelectedRoomId((prev) => {
        if (prev && rmRes.rooms?.some((r) => r.id === prev)) return prev;
        return rmRes.rooms?.[0]?.id || null;
      });
    } catch (err) {
      toast(err.message || 'Failed to load friends and rooms', 'error');
    }
  }, [toast]);

  const loadLeaderboard = useCallback(async () => {
    if (scope === 'room' && !selectedRoomId) {
      setLeaderboard(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams({ period, scope, date: today });
      if (scope === 'room' && selectedRoomId) {
        qs.set('roomId', String(selectedRoomId));
      }
      const res = await api.get(`/friends/leaderboard?${qs.toString()}`);
      setLeaderboard(res);
    } catch (err) {
      toast(err.message || 'Could not load leaderboard', 'error');
    } finally {
      setLoading(false);
    }
  }, [period, scope, selectedRoomId, today, toast]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  const handleAddFriend = async (e) => {
    e.preventDefault();
    if (!friendEmail.trim()) return;
    setAddingFriend(true);
    try {
      const res = await api.post('/friends/add', { email: friendEmail.trim() });
      toast(res.message || 'Friend added!');
      setFriendEmail('');
      await loadMeta();
      loadLeaderboard();
    } catch (err) {
      toast(err.message || 'Could not add friend', 'error');
    } finally {
      setAddingFriend(false);
    }
  };

  const handleRemoveFriend = async (friendId, name) => {
    try {
      await api.del(`/friends/${friendId}`);
      toast(`Removed ${name} from friends`);
      await loadMeta();
      loadLeaderboard();
    } catch (err) {
      toast(err.message || 'Could not remove friend', 'error');
    }
  };

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    try {
      const res = await api.post('/friends/rooms', { name: newRoomName.trim() });
      toast(`Created "${res.room.name}" — Invite code: ${res.room.invite_code}`);
      setNewRoomName('');
      setCreateRoomOpen(false);
      await loadMeta();
      setSelectedRoomId(res.room.id);
      setScope('room');
    } catch (err) {
      toast(err.message || 'Could not create room', 'error');
    }
  };

  const handleJoinRoom = async (e) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    try {
      const res = await api.post('/friends/rooms/join', { invite_code: joinCode.trim() });
      toast(`Joined "${res.room.name}"!`);
      setJoinCode('');
      setJoinRoomOpen(false);
      await loadMeta();
      setSelectedRoomId(res.room.id);
      setScope('room');
    } catch (err) {
      toast(err.message || 'Could not join room', 'error');
    }
  };

  const handleLeaveOrDeleteRoom = async (room) => {
    try {
      if (room.isOwner) {
        await api.del(`/friends/rooms/${room.id}`);
        toast(`Deleted room "${room.name}"`);
      } else {
        await api.post(`/friends/rooms/${room.id}/leave`);
        toast(`Left room "${room.name}"`);
      }
      await loadMeta();
      if (selectedRoomId === room.id) {
        setScope('friends');
      }
    } catch (err) {
      toast(err.message || 'Action failed', 'error');
    }
  };

  const copyInviteCode = (code) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(code);
    toast(`Copied invite code ${code}`);
    setTimeout(() => setCopiedCode(''), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Friends &amp; Leaderboard
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Compete with friends in study rooms or head-to-head across weekly, monthly, and all-time rankings.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setJoinRoomOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <KeyRound className="h-4 w-4 text-slate-500" />
            Join Room
          </button>
          <button
            type="button"
            onClick={() => setCreateRoomOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Create Room
          </button>
        </div>
      </div>

      {/* Controls: Period & Scope */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Scope Tabs */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setScope('friends')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              scope === 'friends'
                ? 'bg-teal-50 border-teal-300 text-teal-800'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            All Friends ({friends.length + 1})
          </button>
          {rooms.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setSelectedRoomId(r.id);
                setScope('room');
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                scope === 'room' && selectedRoomId === r.id
                  ? 'bg-teal-50 border-teal-300 text-teal-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Trophy className="h-3.5 w-3.5 text-amber-500" />
              {r.name}
            </button>
          ))}
        </div>

        {/* Period Switcher */}
        <div className="inline-flex self-start md:self-auto rounded-xl border border-slate-200 bg-slate-100 p-0.5" role="tablist">
          {[
            { id: 'weekly', label: 'Weekly' },
            { id: 'monthly', label: 'Monthly' },
            { id: 'all', label: 'All Time' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={period === p.id}
              onClick={() => setPeriod(p.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                period === p.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Leaderboard Table */}
        <section className="lg:col-span-2 rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-500" />
                {scope === 'room' && leaderboard?.room
                  ? `${leaderboard.room.name} Leaderboard`
                  : 'Friends Leaderboard'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {period === 'weekly'
                  ? 'Current week (Mon–Sun)'
                  : period === 'monthly'
                  ? 'Current month'
                  : 'All recorded time'}
                {leaderboard?.room?.invite_code ? ` · Invite: ${leaderboard.room.invite_code}` : ''}
              </p>
            </div>
            <Link
              to="/focus"
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 border border-teal-200 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            >
              <Timer className="h-3.5 w-3.5" />
              Start Focus
            </Link>
          </div>

          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Loading rankings…</div>
          ) : !leaderboard || leaderboard.entries.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No participants yet. Add a friend by email or create a Study Room!
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {leaderboard.entries.map((entry) => (
                <div
                  key={entry.userId}
                  className={`px-5 py-4 flex items-center gap-3.5 transition-colors ${
                    entry.isCurrentUser ? 'bg-teal-50/50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <RankBadge rank={entry.rank} />
                  <div
                    className={`h-9 w-9 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                      entry.isCurrentUser
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {getInitials(entry.name)}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {entry.name}
                        </p>
                        {entry.isCurrentUser && (
                          <span className="rounded-full bg-teal-700 text-white px-2 py-0.5 text-[10px] font-bold">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-sm font-bold text-slate-900 tabular-nums">
                          {formatHours(entry.totalHours)}
                        </span>
                      </div>
                    </div>
                    <ProgressBar
                      value={entry.progressPct}
                      color={
                        entry.rank === 1
                          ? '#D97706'
                          : entry.isCurrentUser
                          ? '#0F766E'
                          : '#64748B'
                      }
                      height="h-2"
                      label={`${entry.name} progress`}
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                      <span>
                        {entry.focusSessions} focus session{entry.focusSessions === 1 ? '' : 's'} ·{' '}
                        {entry.tasksCompleted} tasks
                      </span>
                      <span>
                        {entry.rank === 1 && entry.totalHours > 0
                          ? 'Leading'
                          : entry.gapToLeader > 0
                          ? `${entry.gapToLeader} h behind #1`
                          : 'Tied'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right Panel: Study Rooms & Add Friend */}
        <div className="space-y-4">
          {/* Study Rooms */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Your Study Rooms</h2>
              <button
                type="button"
                onClick={() => setCreateRoomOpen(true)}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
              >
                + New
              </button>
            </div>
            {rooms.length === 0 ? (
              <p className="text-xs text-slate-500">
                Create a room and share its invite code to compete with classmates.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {rooms.map((r) => (
                  <li
                    key={r.id}
                    className="rounded-xl border border-slate-200 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{r.name}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {r.member_count} member{r.member_count === 1 ? '' : 's'}
                          {r.isOwner ? ' · Owner' : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLeaveOrDeleteRoom(r)}
                        title={r.isOwner ? 'Delete room' : 'Leave room'}
                        aria-label={r.isOwner ? `Delete ${r.name}` : `Leave ${r.name}`}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        {r.isOwner ? <Trash2 className="h-3.5 w-3.5" /> : <LogOut className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200/80 px-2.5 py-1.5">
                      <code className="text-xs font-bold tracking-wider text-slate-800">
                        {r.invite_code}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyInviteCode(r.invite_code)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                      >
                        {copiedCode === r.invite_code ? (
                          <>
                            <Check className="h-3 w-3" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Add Friend by Email */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">Add Friend by Email</h2>
            </div>
            <form onSubmit={handleAddFriend} className="flex gap-2">
              <input
                type="email"
                required
                value={friendEmail}
                onChange={(e) => setFriendEmail(e.target.value)}
                placeholder="friend@example.com"
                aria-label="Friend email address"
                className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
              <button
                type="submit"
                disabled={addingFriend}
                className="rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer shrink-0"
              >
                Add
              </button>
            </form>
            <p className="text-[11px] text-slate-400">
              Only display names and total study hours are shared — your routines, notes, and plans stay private.
            </p>

            {friends.length > 0 && (
              <ul className="pt-2 border-t border-slate-100 divide-y divide-slate-100">
                {friends.map((f) => (
                  <li key={f.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-7 w-7 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold flex items-center justify-center shrink-0">
                        {getInitials(f.name)}
                      </span>
                      <span className="text-xs font-medium text-slate-800 truncate">{f.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveFriend(f.id, f.name)}
                      aria-label={`Remove ${f.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Create Room Modal */}
      <Modal
        open={createRoomOpen}
        title="Create a Study Room"
        subtitle="You'll receive a shareable invite code to bring friends in."
        onClose={() => setCreateRoomOpen(false)}
      >
        <form onSubmit={handleCreateRoom} className="space-y-4">
          <div>
            <label htmlFor="rm-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Room Name
            </label>
            <input
              id="rm-name"
              type="text"
              required
              minLength={2}
              maxLength={60}
              value={newRoomName}
              onChange={(e) => setNewRoomName(e.target.value)}
              placeholder="e.g., Semester Finals Club"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateRoomOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Create Room
            </button>
          </div>
        </form>
      </Modal>

      {/* Join Room Modal */}
      <Modal
        open={joinRoomOpen}
        title="Join a Study Room"
        subtitle="Enter an invite code shared by a friend (try SF-DEMO26)."
        onClose={() => setJoinRoomOpen(false)}
      >
        <form onSubmit={handleJoinRoom} className="space-y-4">
          <div>
            <label htmlFor="rm-code" className="block text-xs font-semibold text-slate-700 mb-1">
              Invite Code
            </label>
            <input
              id="rm-code"
              type="text"
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="SF-XXXXXX"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono tracking-wider uppercase focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setJoinRoomOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Join Room
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
