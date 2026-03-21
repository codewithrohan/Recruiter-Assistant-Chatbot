import mongoose from "mongoose";

// Basic candidate schema for uploaded CV content and parsed skills.
const candidateSchema = new mongoose.Schema(
  {
    jobId: { type: mongoose.Schema.Types.ObjectId, ref: "Job", required: true },
    name: { type: String, required: true },
    email: { type: String, default: "" },
    cvFile: { type: String, default: "" },
    extractedText: { type: String, default: "" },
    skills: [{ type: String }],
  },
  { timestamps: true }
);

const Candidate = mongoose.model("Candidate", candidateSchema);

export default Candidate;
