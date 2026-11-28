import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  sessionId?: string;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;

    const sessionIdHeader = req.headers['x-session-id'];
    const sessionId =
      typeof sessionIdHeader === 'string' ? sessionIdHeader.trim() : undefined;
    req.sessionId = sessionId;

    // Ensure user exists in PostgreSQL via atomic upsert
    await db
      .insert(users)
      .values({
        uid: decodedToken.uid,
        email: decodedToken.email || '',
        displayName: decodedToken.name || '',
        photoUrl: decodedToken.picture || '',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: decodedToken.email || '',
          displayName: decodedToken.name || '',
          photoUrl: decodedToken.picture || '',
          updatedAt: new Date(),
        },
      });

    // Check if the device session has been explicitly revoked
    if (sessionId) {
      const existingSession = await db
        .select()
        .from(userSessions)
        .where(
          and(
            eq(userSessions.id, sessionId),
            eq(userSessions.userUid, decodedToken.uid)
          )
        )
        .limit(1);

      if (existingSession[0]?.revokedAt) {
        res.status(401).json({
          error: 'Session has been revoked. Please sign in again.',
          code: 'SESSION_REVOKED',
        });
        return;
      }
    }

    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
  }
};
