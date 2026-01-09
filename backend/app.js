import * as dotenv from "dotenv";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import express from "express";
import fetch from "node-fetch";
import cookieParser from "cookie-parser";
import cors from "cors";

dotenv.config();

const app = express();

// Middleware
app.use(cors({
  origin: "http://localhost:5173", // Vite default port
  credentials: true, // Cho phép gửi cookie
}));
app.use(express.json());
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 8000;

// ==================== DATABASE ====================
const mongoDBURI = process.env.MONGO_DB_URI;

mongoose.connect(mongoDBURI)
  .then(() => console.log(" MongoDB connected"))
  .catch((err) => console.error(" MongoDB error:", err));

// User Schema
const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    trim: true,
    required: [true, "Please provide a name"],
    minlength: 3,
    maxlength: 56,
  },
  email: {
    type: String,
    match: [
      /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/,
      "Please provide a valid email.",
    ],
    unique: true,
    required: true,
  },
  avatar: {
    type: String,
    default: "",
  },
  googleId: {
    type: String,
    unique: true,
    sparse: true,
  },
  lastLogin: {
    type: Date,
    default: Date.now,
  },
}, {
  timestamps: true,
});

UserSchema.methods.generateToken = function () {
  const token = jwt.sign(
    { id: this._id, email: this.email }, 
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_LIFETIME }
  );
  return token;
};

const User = mongoose.model("User", UserSchema);

// ==================== OAUTH CONFIG ====================
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const GOOGLE_OAUTH_URL = process.env.GOOGLE_OAUTH_URL;
const GOOGLE_ACCESS_TOKEN_URL = process.env.GOOGLE_ACCESS_TOKEN_URL;
const GOOGLE_TOKEN_INFO_URL = process.env.GOOGLE_TOKEN_INFO_URL;
const GOOGLE_CALLBACK_URL = "http://localhost:8000/google/callback";

const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
];

// ==================== AUTH MIDDLEWARE ====================
const authMiddleware = (req, res, next) => {
  try {
    // Ưu tiên lấy từ cookie
    let token = req.cookies.auth_token;

    // Fallback sang header
    if (!token) {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Bearer ")) {
        token = authHeader.substring(7);
      }
    }

    if (!token) {
      return res.status(401).json({ message: "No token provided" });
    }

    // console.log("token: ", token);
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.id;
    req.email = decoded.email;
    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Token expired" });
    }
    return res.status(401).json({ message: "Invalid token" });
  }
};

// ==================== ROUTES ====================

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "OK", message: "Server is running" });
});

// Step 1: Redirect to Google OAuth
app.get("/", (req, res) => {
  const state = Math.random().toString(36).substring(7);
  const scopes = GOOGLE_OAUTH_SCOPES.join(" ");
  
  const GOOGLE_OAUTH_CONSENT_SCREEN_URL = 
    `${GOOGLE_OAUTH_URL}?` +
    `client_id=${GOOGLE_CLIENT_ID}&` +
    `redirect_uri=${encodeURIComponent(GOOGLE_CALLBACK_URL)}&` +
    `access_type=offline&` +
    `response_type=code&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scopes)}`;
  
  res.redirect(GOOGLE_OAUTH_CONSENT_SCREEN_URL);
});

// Step 2: Google Callback - Exchange code for tokens
app.get("/google/callback", async (req, res) => {
  const { code } = req.query;

  if (!code) {
    return res.status(400).json({ message: "No authorization code provided" });
  }

  try {
    // Exchange authorization code for access token & id_token
    const tokenResponse = await fetch(GOOGLE_ACCESS_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: GOOGLE_CALLBACK_URL,
        grant_type: "authorization_code",
      }),
    });

    const tokenData = await tokenResponse.json();
    
    if (!tokenData.id_token) {
      console.error("Token error:", tokenData);
      return res.status(400).json({ message: "Failed to get id_token" });
    }

    const { id_token } = tokenData;

    // Verify and extract information from id_token
    const tokenInfoResponse = await fetch(
      `${GOOGLE_TOKEN_INFO_URL}?id_token=${id_token}`
    );

    const tokenInfo = await tokenInfoResponse.json();
    
    if (tokenInfo.error) {
      console.error("Token info error:", tokenInfo);
      return res.status(400).json({ message: "Invalid token" });
    }

    const { email, name, sub: googleId, picture } = tokenInfo;

    // Find or create user
    let user = await User.findOne({ email }).select("-__v");

    if (!user) {
      console.log("Creating new user:", email);
      user = await User.create({ 
        email, 
        name, 
        googleId,
        avatar: picture || "",
      });
      console.log(" Created user:", user.name);
    } else {
      console.log(" User exists:", email);
      // Update last login and info
      user.lastLogin = new Date();
      user.avatar = picture || user.avatar;
      user.name = name || user.name;
      await user.save();
    }

    // Generate JWT token
    const token = user.generateToken();

    // Set HttpOnly cookie
    res.cookie("auth_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    // Redirect to success page hoặc trả về JSON
    res.redirect("http://localhost:5173");

  } catch (error) {
    console.error("OAuth callback error:", error);
    res.status(500).json({ 
      message: "Authentication failed", 
      error: error.message 
    });
  }
});

// Get current user (Protected)
app.get("/api/me", authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("-__v -googleId");
    
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    res.json({ 
      success: true,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        lastLogin: user.lastLogin,
      }
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
});

// Logout
app.post("/api/logout", authMiddleware, (req, res) => {
  res.clearCookie("auth_token");
  res.json({ success: true, message: "Logged out successfully" });
});

// ==================== TEST ENDPOINT (Development only) ====================
if (process.env.NODE_ENV === "development") {
  app.post("/api/test-login", async (req, res) => {
    try {
      let user = await User.findOne({ email: "test@example.com" });
      
      if (!user) {
        user = await User.create({
          email: "test@example.com",
          name: "Test User",
          avatar: "https://i.pravatar.cc/150?img=3",
          googleId: "test-google-id-123",
        });
        console.log(" Created test user");
      } else {
        user.lastLogin = new Date();
        await user.save();
        console.log(" Updated test user");
      }

      const token = user.generateToken();

      res.cookie("auth_token", token, {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.json({ 
        success: true,
        message: "Test login successful",
        user: {
          name: user.name,
          email: user.email,
          avatar: user.avatar,
        }
      });
    } catch (error) {
      res.status(500).json({ message: "Error creating test user" });
    }
  });

  // Test page
  app.get("/test", (req, res) => {
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Test SSO</title>
        <style>
          body { font-family: Arial; max-width: 800px; margin: 50px auto; padding: 20px; }
          button { padding: 10px 20px; margin: 10px 5px; cursor: pointer; }
          #user-info { margin-top: 20px; padding: 20px; background: #f5f5f5; border-radius: 8px; }
          img { border-radius: 50%; }
        </style>
      </head>
      <body>
        <h1> Test SSO Backend</h1>
        
        <div>
          <h3>Quick Test (No OAuth):</h3>
          <button onclick="testLogin()"> Test Login (Fake User)</button>
        </div>
        
        <div>
          <h3>Real Google OAuth:</h3>
          <button onclick="window.location.href='/'"> Login with Google</button>
        </div>
        
        <div id="user-info"></div>
        
        <div id="actions" style="display:none; margin-top: 20px;">
          <button onclick="getUserInfo()"> Refresh Info</button>
          <button onclick="logout()"> Logout</button>
        </div>

        <script>
          async function testLogin() {
            const res = await fetch('/api/test-login', {
              method: 'POST',
              credentials: 'include'
            });
            const data = await res.json();
            if (res.ok) {
              alert(' ' + data.message);
              getUserInfo();
            }
          }

          async function getUserInfo() {
            const res = await fetch('/api/me', { credentials: 'include' });
            if (res.ok) {
              const data = await res.json();
              document.getElementById('user-info').innerHTML = 
                '<h2> Welcome ' + data.user.name + '!</h2>' +
                '<img src="' + data.user.avatar + '" width="100" />' +
                '<p><strong>Email:</strong> ' + data.user.email + '</p>' +
                '<p><strong>Last Login:</strong> ' + new Date(data.user.lastLogin).toLocaleString() + '</p>';
              document.getElementById('actions').style.display = 'block';
            } else {
              document.getElementById('user-info').innerHTML = '<p> Not logged in</p>';
              document.getElementById('actions').style.display = 'none';
            }
          }

          async function logout() {
            const res = await fetch('/api/logout', {
              method: 'POST',
              credentials: 'include'
            });
            if (res.ok) {
              document.getElementById('user-info').innerHTML = '<p> Logged out</p>';
              document.getElementById('actions').style.display = 'none';
            }
          }

          window.onload = getUserInfo;
        </script>
      </body>
      </html>
    `);
  });
}

// ==================== ERROR HANDLER ====================
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: "Something went wrong!" });
});

// ==================== START SERVER ====================
app.listen(PORT, () => {
  console.log(` Server running on: http://localhost:${PORT}`);
  console.log(` Environment: ${process.env.NODE_ENV || 'development'}`);
  if (process.env.NODE_ENV === "development") {
    console.log(` Test page: http://localhost:${PORT}/test`);
  }
});