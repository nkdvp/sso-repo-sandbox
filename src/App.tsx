import { useEffect, useState } from "react";
import "./App.css";
import Profile from "./components/profile/Profile";

// Backend API URL
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

// User type cho Google OAuth
type UserType = {
	id: string;
	name: string;
	email: string;
	avatar: string;
	lastLogin: string;
};

function App() {
	const [user, setUser] = useState<UserType | null>(null);
	const [loading, setLoading] = useState(true);

	// Check if user is logged in on mount
	useEffect(() => {
		checkAuthStatus();
	}, []);

	// Kiểm tra xem user đã login chưa (qua cookie)
	const checkAuthStatus = async () => {
		try {
			setLoading(true);
			const response = await fetch(`${API_URL}/api/me`, {
				credentials: "include", // Gửi cookie kèm theo
			});

			if (response.ok) {
				const data = await response.json();
				setUser(data.user);
			} else {
				setUser(null);
			}
		} catch (error) {
			console.error("Error checking auth status:", error);
			setUser(null);
		} finally {
			setLoading(false);
		}
	};

	// Redirect to Google OAuth
	const redirectToGoogleOAuth = () => {
		// Redirect đến backend endpoint, backend sẽ redirect đến Google
		window.location.href = `${API_URL}/`;
	};

	// Logout
	const handleLogout = async () => {
		try {
			await fetch(`${API_URL}/api/logout`, {
				method: "POST",
				credentials: "include",
			});
			setUser(null);
		} catch (error) {
			console.error("Logout error:", error);
		}
	};

	// Loading state
	if (loading) {
		return (
			<div className="loading-container">
				<h4>Loading...</h4>
			</div>
		);
	}

	// If user is logged in, show profile
	if (user) {
		return <Profile user={user} onLogout={handleLogout} />;
	}

	// Login screen
	return (
		<div className="login-container">
			<h1>Login to MyApp</h1>
			<button className="google-button" onClick={redirectToGoogleOAuth}>
				<img
					src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"
					alt="Google Logo"
				/>
				Login with Google
			</button>
		</div>
	);
}

export default App;