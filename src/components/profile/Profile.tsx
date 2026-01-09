import "./profile.css";

type UserType = {
	id: string;
	name: string;
	email: string;
	avatar: string;
	lastLogin: string;
};

type ProfileProps = {
	user: UserType;
	onLogout: () => void;
};

const Profile = ({ user, onLogout }: ProfileProps) => {
	return (
		<div className="user-info">
			<h2>Welcome Back!</h2>
			<div className="avatar-container">
				<img
					src={user.avatar}
					alt="User Avatar"
					className="avatar"
				/>
			</div>
			<div className="info-container">
				<p><strong>Name:</strong> {user.name}</p>
				<p><strong>Email:</strong> {user.email}</p>
				<p><strong>Last Login:</strong> {new Date(user.lastLogin).toLocaleString()}</p>
			</div>
			<button className="logout-button" onClick={onLogout}>
				Logout
			</button>
		</div>
	);
};

export default Profile;