import React, { useState } from 'react';
import { X, ShieldCheck, Phone, Mail, KeyRound, Lock } from 'lucide-react';
import { apiFetch, detectPrefixClient, setAuthToken } from '../lib/api.ts';
import type { UserProfile } from '../types.ts';

interface AuthModalProps {
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onSuccess: (user: UserProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  initialMode = 'login',
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [transactionPin, setTransactionPin] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [sandboxOtp, setSandboxOtp] = useState('');

  const detectedNet = detectPrefixClient(phoneNumber);

  const handleRequestOtp = async () => {
    setError('');
    setInfo('');
    if (!email.includes('@')) {
      setError('Enter a valid email address first.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ sent: boolean; message: string; sandboxOtp?: string }>(
        '/auth/request-otp',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        }
      );
      setInfo(res.message);
      if (res.sandboxOtp) {
        setSandboxOtp(res.sandboxOtp);
        setOtpCode(res.sandboxOtp);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send OTP');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password: loginPassword }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(transactionPin)) {
      setError('Transaction PIN must be exactly 4 digits.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          phoneNumber,
          password,
          transactionPin,
          otpCode: otpCode || undefined,
          referralCode: referralCode || undefined,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c2822]/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#dce7e0] shadow-2xl overflow-hidden my-auto">
        <div className="bg-[#0b5d3b] px-6 py-5 flex items-center justify-between text-white">
          <div>
            <h2 className="text-lg font-bold tracking-tight">
              {mode === 'login' ? 'Sign In to ABU datasub' : 'Create ABU datasub Account'}
            </h2>
            <p className="text-xs text-white/80 mt-0.5">
              {mode === 'login'
                ? 'Access your Naira wallet, NUBAN accounts & instant VTU'
                : 'Nigerian +234 onboarding with mandatory 4-digit PIN security'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#eef5f1] mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                mode === 'login' ? 'bg-white text-[#0b5d3b] shadow-xs' : 'text-[#5b6e64]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                mode === 'register' ? 'bg-white text-[#0b5d3b] shadow-xs' : 'text-[#5b6e64]'
              }`}
            >
              Register Account
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-4 rounded-xl bg-[#eef5f1] border border-[#0b5d3b]/20 px-3.5 py-2.5 text-xs font-medium text-[#0b5d3b]">
              {info}
              {sandboxOtp && (
                <span className="block mt-1 font-mono font-bold text-[#1c2822]">
                  Sandbox OTP: {sandboxOtp}
                </span>
              )}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1c2822] mb-1.5">
                  Email or Nigerian Phone Number
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#5b6e64] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or 0803..."
                    className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] pl-9 pr-3 py-2.5 text-sm focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1c2822] mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#5b6e64] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] pl-9 pr-3 py-2.5 text-sm focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-[#0b5d3b] py-3 text-sm font-semibold text-white hover:bg-[#147a50] transition-colors disabled:opacity-50"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#1c2822] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Amina Bello Danjuma"
                  className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                    Nigerian Phone (+234)
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#5b6e64] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      required
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="08031234567"
                      className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] pl-9 pr-3 py-2.5 text-sm font-mono focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                    />
                  </div>
                  {detectedNet && (
                    <p className="mt-1 text-[11px] font-semibold text-[#0b5d3b]">
                      Detected Network: {detectedNet}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                    4-Digit Transaction PIN
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#5b6e64] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      required
                      value={transactionPin}
                      onChange={(e) => setTransactionPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] pl-9 pr-3 py-2.5 text-sm font-mono tracking-widest focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1c2822] mb-1">Email Address</label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="amina@example.ng"
                    className="flex-1 rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleRequestOtp}
                    disabled={loading}
                    className="rounded-xl border border-[#0b5d3b] px-3 py-2 text-xs font-semibold text-[#0b5d3b] hover:bg-[#eef5f1] transition-colors whitespace-nowrap shrink-0"
                  >
                    Send OTP
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                    Email OTP (Optional)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6-digit code"
                    className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm font-mono focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                    Referral Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                    placeholder="ABU..."
                    className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm font-mono focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1c2822] mb-1">
                  Password (min 6 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create strong password"
                  className="w-full rounded-xl border border-[#dce7e0] bg-[#f7faf8] px-3 py-2.5 text-sm focus:border-[#0b5d3b] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-[#0b5d3b] py-3 text-sm font-semibold text-white hover:bg-[#147a50] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'Creating Account...' : 'Create Free Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
