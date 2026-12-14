import fs from 'node:fs';
import { Router } from 'express';
import { verifyFileAccessToken } from '../utils/crypto.js';
import { resolvePrivatePath } from '../utils/storage.js';
import { AppError } from '../middleware/validate.js';

const router = Router();

router.get('/signed/:token', (req, res, next) => {
  try {
    const payload = verifyFileAccessToken(req.params.token);
    const fullPath = resolvePrivatePath(payload.storagePath);
    if (!fs.existsSync(fullPath)) {
      throw new AppError(404, 'File not found in secure storage.');
    }

    res.setHeader('Content-Type', payload.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Content-Disposition', `inline; filename="${payload.downloadName}"`);
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    if ((err as Error).message.includes('expired') || (err as Error).message.includes('signature')) {
      next(new AppError(403, (err as Error).message));
      return;
    }
    next(err);
  }
});

export default router;
