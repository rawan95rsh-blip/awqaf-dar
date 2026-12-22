import { Router } from 'express';
import { login, registerCenter, resendCenterCode, verifyCenter } from '../controllers/authController';
import {
  requestPasswordReset,
  resetPassword,
  verifyPasswordResetCode,
} from '../controllers/passwordResetController';
import {
  authWriteRateLimiter,
  loginRateLimiter,
} from '../middleware/rateLimit';

const router = Router();

router.post('/login', loginRateLimiter, login);
router.post('/register-center', authWriteRateLimiter, registerCenter);
router.post('/verify-center', authWriteRateLimiter, verifyCenter);
router.post('/resend-code', authWriteRateLimiter, resendCenterCode);
router.post('/forgot-password', authWriteRateLimiter, requestPasswordReset);
router.post('/verify-reset-code', authWriteRateLimiter, verifyPasswordResetCode);
router.post('/reset-password', authWriteRateLimiter, resetPassword);

export default router;
