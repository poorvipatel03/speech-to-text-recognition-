import express, { Router } from 'express';
import { transcriptionController } from '../controllers/transcription.controller.ts';
import { requireAuth } from '../middleware/auth.middleware.ts';
import { validateBody } from '../middleware/validate.middleware.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';
import {
  createTranscriptionSchema,
  transcribeAudioSchema,
  updateTranscriptionSchema,
} from '../validators/transcription.validator.ts';

export const transcriptionRouter = Router();

transcriptionRouter.use(requireAuth);

transcriptionRouter.get('/', asyncHandler(transcriptionController.list));
transcriptionRouter.get('/:id', asyncHandler(transcriptionController.getById));
transcriptionRouter.post(
  '/audio',
  express.json({ limit: '16mb' }),
  validateBody(transcribeAudioSchema),
  asyncHandler(transcriptionController.transcribeAudio)
);
transcriptionRouter.post(
  '/',
  validateBody(createTranscriptionSchema),
  asyncHandler(transcriptionController.create)
);
transcriptionRouter.put(
  '/:id',
  validateBody(updateTranscriptionSchema),
  asyncHandler(transcriptionController.update)
);
transcriptionRouter.delete('/:id', asyncHandler(transcriptionController.remove));
