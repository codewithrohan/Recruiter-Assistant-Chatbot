import { NavLink } from "react-router-dom";

const links = [
  { to: "/", label: "Dashboard" },
  { to: "/create-job", label: "Create Job" },
  { to: "/upload-cv", label: "Upload CV" },
  { to: "/rankings", label: "Rankings" },
  { to: "/chatbot", label: "Chatbot" },
  { to: "/login", label: "Login" },
];

function Navbar() {
  return (
    <header className="navbar">
      <h2 className="brand">Recruiter Assistant</h2>
      <nav className="nav-links">
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === "/"}
            className={({ isActive }) =>
              isActive ? "nav-link nav-link-active" : "nav-link"
            }
          >
            {link.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}

export default Navbar;
