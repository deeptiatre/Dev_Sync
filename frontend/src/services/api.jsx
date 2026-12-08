import axios from 'axios';

// Axios instance configured for secure Cookie-based authentication
const api = axios.create({
    baseURL: "http://localhost:5000/api",
    withCredentials: true // Automatically transmits secure HTTP-only cookies
});

export default api;
