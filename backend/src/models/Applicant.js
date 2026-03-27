import mongoose from "mongoose";

const ApplicantSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true },
    passportNumber: { type: String, required: true, index: true },
    dob: { type: String }, // store as ISO string "YYYY-MM-DD" or null
    passportExpiry: { type: String }, // ISO date string "YYYY-MM-DD"
    nationality: { type: String },
    phone: { type: String },
    email: { type: String },
    priorityLevel: { type: String, enum: ["HIGH", "NORMAL"], default: "NORMAL" },
    destination: { type: String, enum: ["BRAZIL", "PORTUGAL"], default: "BRAZIL" },
    processed: { type: Boolean, default: false }
  },
  { timestamps: true }
);

export const Applicant = mongoose.model("Applicant", ApplicantSchema);

