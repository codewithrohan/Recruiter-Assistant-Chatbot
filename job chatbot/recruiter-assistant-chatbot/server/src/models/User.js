import mongoose from "mongoose";

// Basic user schema for recruiter authentication/authorization.
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, default: "recruiter" },
  },
  { timestamps: true }
);

const User = mongoose.model("User", userSchema);

export default User;
