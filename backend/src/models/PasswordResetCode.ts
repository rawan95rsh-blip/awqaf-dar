import { Schema, model, type InferSchemaType, type Types } from 'mongoose';

const passwordResetCodeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    method: { type: String, enum: ['phone', 'civil'], required: true },
    identifier: { type: String, required: true, trim: true, index: true },
    code: {
      type: String,
      required: true,
      trim: true,
      match: [/^\d{6}$/, 'رمز إعادة كلمة المرور يجب أن يكون 6 أرقام'],
    },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    /** يبقى السجل يوماً كاملاً حتى يُحسب حد الرسائل اليومي بعد انتهاء صلاحية الرمز */
    purgeAt: { type: Date, required: true },
  },
  { timestamps: true }
);

passwordResetCodeSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });
passwordResetCodeSchema.index({ userId: 1, createdAt: -1 });

export type PasswordResetCodeDocument = InferSchemaType<typeof passwordResetCodeSchema> & {
  _id: Types.ObjectId;
};

export const PasswordResetCode = model('PasswordResetCode', passwordResetCodeSchema);
