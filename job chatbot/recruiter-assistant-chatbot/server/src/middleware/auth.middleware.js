import jwt from "jsonwebtoken";

const getJwtSecret = () => process.env.JWT_SECRET || "dev_jwt_secret_change_me";

export const requireAuth = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || "";
    const [scheme, token] = authHeader.split(" ");

    if (scheme !== "Bearer" || !token) {
      return res.status(401).json({
        success: false,
        message: "Authorization token is required.",
      });
    }

    const payload = jwt.verify(token, getJwtSecret());
    req.auth = {
      userId: payload.userId,
      role: payload.role,
    };

    return next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token.",
    });
  }
};
