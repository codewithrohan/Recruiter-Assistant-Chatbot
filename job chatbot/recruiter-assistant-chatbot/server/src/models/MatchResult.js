import mongoose from "mongoose";

// Basic match-result schema for candidate-job similarity ranking output.
const matchResultSchema = new mongoose.Schema(
  {
    candidateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Candidate",
      required: true,
    },
    jobId: { type: mongoose.Schema.Types.ObjectId, ref: "Job", required: true },
    similarityScore: { type: Number, default: 0 },
    rankingPosition: { type: Number, default: 0 },
    explanation: { type: String, default: "" },
  },
  { timestamps: true }
);

const MatchResult = mongoose.model("MatchResult", matchResultSchema);

export default MatchResult;
