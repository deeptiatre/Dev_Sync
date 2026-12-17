import axios from 'axios';

// Axios instance configured for secure first-party Cookie-based authentication
// In production on Vercel, /api is proxied to the Render backend via vercel.json
const api = axios.create({
    baseURL: import.meta.env.PROD ? "/api" : "http://localhost:5000/api",
    withCredentials: true // Automatically transmits secure HTTP-only cookies
});

export default api;
