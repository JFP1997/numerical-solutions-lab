// Shared helpers for the Vercel API routes.
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

export const supabase =
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    : null;

// Dedicated client for user-facing Supabase Auth calls (resetPasswordForEmail,
// verifyOtp, getUser). A fresh instance per call so any session they produce
// (e.g. verifyOtp returns a user session) never lands on the shared
// service-role client — a stored session would make later service calls
// (storage uploads, table writes) authenticate as that user and trip RLS.
export function authClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export const ADMIN_PIN = process.env.ADMIN_PIN || 'Iron450';
export const REQUIRE_APPROVAL = (process.env.REQUIRE_APPROVAL || 'true') === 'true';
export const MIN_PASSWORD_LEN = 6;

export function json(res, status, data) {
  res.status(status).setHeader('Content-Type', 'application/json').json(data);
}

export function makeSalt() {
  return crypto.randomBytes(16).toString('hex');
}

// Matches the Apps Script hashing: sha256(salt + ":" + password)
export function hashPassword(password, salt) {
  return crypto.createHash('sha256').update(salt + ':' + password).digest('hex');
}

export function verifyPassword(password, salt, hash) {
  if (!password || !salt || !hash) return false;
  return hashPassword(password, salt) === hash;
}

// Strictly required on Vercel: the front-end reads env only via the API.
export function envReady() {
  return !!supabase;
}
