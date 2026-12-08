# DevSync — Complete Project Document
### Real-Time Collaborative Code Editor for Developer Teams

---

## Table of Contents

1. Project Overview — Kya Bana Rahe Hain
2. Tech Stack — Kya Use Hoga Aur Kyun
3. System Architecture — Poora Structure
4. Database Design — MongoDB Schema
5. Feature 1: Authentication
6. Feature 2: Code Editor (Monaco)
7. Feature 3: Real-Time Collaboration (Yjs + Socket.io)
8. Feature 4: Code Execution (Piston API)
9. Feature 5: Branch Isolation (Feature Lanes)
10. Feature 6: Team Chat
11. Feature 7: File Sharing (Multer + Cloudinary)
12. Feature 8: Todo List
13. Feature 9: Smart Notifications (Redis + Nodemailer + Kafka)
14. Frontend Flow — Page by Page
15. Backend Flow — API by API
16. Implementation Sequence — Week by Week Plan

---

---

# 1. Project Overview — Kya Bana Rahe Hain

## Ek Line Mein
DevSync ek browser-based collaborative code editor hai — jahan ek poori developer team ek saath, real-time mein, ek hi codebase pe kaam kar sakti hai — bina VS Code install kiye.

## Problem Jo Solve Ho Rahi Hai
Aaj developers ko ek saath kaam karne ke liye multiple tools use karne padte hain:
- VS Code — code likhne ke liye
- GitHub — share karne ke liye
- Slack — baat karne ke liye
- Trello — tasks ke liye
- Google Drive — files ke liye

Yeh sab alag alag hain — context switch hota rehta hai, communication gap rehta hai, aur real-time collaboration impossible hai.

## DevSync Kya Deta Hai
- Ek browser tab mein poori team ka kaam
- VS Code jaisa editor — directly browser mein
- Real-time collaboration — Google Docs jaisa, but for code
- Code run karna — Replit jaisa — directly browser mein
- Chat, files, todos — sab ek jagah

## Target Users
Developer teams — startups, college projects, open source contributors — jo ek saath remotely kaam karte hain.

---

---

# 2. Tech Stack — Kya Use Hoga Aur Kyun

## Frontend

| Technology | Kahan Use Hoga | Kyun |
|---|---|---|
| React | Poori UI | Component-based, fast |
| Monaco Editor | Code editor UI | VS Code ka engine — free mein use kar sakte hain |
| Yjs | Real-time document sync | OT/CRDT already built-in — khud nahi banana padega |
| Socket.io Client | Server se real-time connected rehna | Events receive karna — code changes, chat, notifications |
| React Router | Pages ke beech navigate karna | SPA routing |
| Axios | REST API calls | HTTP requests |

## Backend

| Technology | Kahan Use Hoga | Kyun |
|---|---|---|
| Node.js + Express | Server, REST APIs | Fast, JavaScript — same language frontend ke saath |
| Socket.io Server | Real-time connections handle karna | Yjs sync, chat, notifications deliver karna |
| Multer | File upload receive karna | Middleware for multipart form data |
| Nodemailer | Email bhejna | Invite links, notification digests |
| JWT | Authentication tokens | Stateless auth |

## Database & Storage

| Technology | Kahan Use Hoga | Kyun |
|---|---|---|
| MongoDB | Sab data store karna | Flexible schema, JavaScript friendly |
| Redis | Sessions, notifications cache, invite expiry | Bahut fast, in-memory storage |
| Cloudinary | Files aur images store karna | CDN, transformations free mein |

## External Services

| Technology | Kahan Use Hoga | Kyun |
|---|---|---|
| Piston API | User ka code safely run karna | Free, supports 50+ languages, sandboxed |
| Kafka | Activity events track karna | High-frequency events ke liye reliable queue |

---

---

# 3. System Architecture — Poora Structure

## High Level Flow

```
Browser (React)
    |
    |--- REST API calls (Axios) ---------> Express Server
    |                                           |
    |--- Socket.io connection ------------> Socket.io Server
    |                                           |
    |--- Yjs sync (via Socket.io) ------->      |
                                           MongoDB
                                           Redis
                                           Kafka
                                           Cloudinary
                                           Piston API
```

## Folder Structure — Backend

```
/backend
  /config
    db.js              — MongoDB connection
    redis.js           — Redis connection
    kafka.js           — Kafka producer/consumer setup
    cloudinary.js      — Cloudinary config
  /models
    User.js
    Project.js
    File.js
    Message.js
    Todo.js
    Notification.js
  /routes
    auth.routes.js
    project.routes.js
    file.routes.js
    todo.routes.js
    notification.routes.js
  /controllers
    auth.controller.js
    project.controller.js
    file.controller.js
    todo.controller.js
    notification.controller.js
  /middleware
    auth.middleware.js     — JWT verify karna
    role.middleware.js     — Owner/Member check
    upload.middleware.js   — Multer config
  /sockets
    index.js              — Socket.io setup
    collaboration.js      — Yjs document sync
    chat.js               — Real-time chat
    notification.js       — Live notifications
  /kafka
    producer.js
    consumer.js
  server.js
```

## Folder Structure — Frontend

```
/frontend/src
  /pages
    Login.jsx
    Register.jsx
    Dashboard.jsx        — Saare projects dikhte hain
    ProjectRoom.jsx      — Main editor page
  /components
    /editor
      CodeEditor.jsx     — Monaco component
      FileExplorer.jsx   — Left sidebar files
      TabBar.jsx         — Open file tabs
      RunOutput.jsx      — Code execution output
    /collaboration
      CursorOverlay.jsx  — Dusron ke cursors
      BranchLane.jsx     — Feature lane selector
    /chat
      ChatPanel.jsx
      MessageInput.jsx
    /todo
      TodoPanel.jsx
      TodoItem.jsx
    /notifications
      NotificationBell.jsx
      NotificationList.jsx
    /files
      FileUpload.jsx
      FileList.jsx
  /context
    AuthContext.jsx      — Global user state
    SocketContext.jsx    — Socket.io connection
  /services
    api.js               — Axios instance
    socket.js            — Socket.io client
```

---

---

# 4. Database Design — MongoDB Schema

## User Schema
```
User {
  _id
  name
  email
  password (hashed)
  avatar
  createdAt
}
```

## Project Schema
```
Project {
  _id
  name
  description
  owner: User._id
  members: [
    {
      user: User._id
      role: "owner" | "admin" | "member" | "viewer"
      joinedAt
    }
  ]
  files: [File._id]
  createdAt
}
```

## File Schema
```
File {
  _id
  project: Project._id
  name
  path           — e.g. "/src/index.js"
  content        — actual code content
  language       — "javascript", "python", etc.
  uploadedBy: User._id
  cloudinaryUrl  — agar binary file hai (image, pdf)
  createdAt
  updatedAt
}
```

## Message Schema (Chat)
```
Message {
  _id
  project: Project._id
  sender: User._id
  content
  fileAttachment: {
    url
    name
    type
  }
  createdAt
}
```

## Todo Schema
```
Todo {
  _id
  project: Project._id
  title
  assignedTo: User._id
  status: "pending" | "done"
  createdBy: User._id
  completedAt
  createdAt
}
```

## Notification Schema
```
Notification {
  _id
  user: User._id       — kisko notification hai
  project: Project._id
  type: "mention" | "task_update" | "file_upload" | "invite"
  message
  isRead: Boolean
  createdAt
}
```

---

---

# 5. Feature 1: Authentication

## Kya Karta Hai
User register, login, logout kar sakta hai. Poore platform ka access sirf logged-in users ko milta hai.

## Prerequisites
- MongoDB connected hona chahiye
- JWT secret key .env mein honi chahiye
- Redis connected hona chahiye (session ke liye)

## Backend Flow

### Register
```
POST /api/auth/register
Body: { name, email, password }

1. Email already hai? — Error return karo
2. Password bcrypt se hash karo
3. MongoDB mein save karo
4. JWT token generate karo
5. Token return karo
```

### Login
```
POST /api/auth/login
Body: { email, password }

1. Email se user dhundo MongoDB mein
2. bcrypt se password compare karo
3. Match? JWT token generate karo
4. Redis mein session store karo (expiry 7 days)
5. Token return karo
```

### Auth Middleware
```
Har protected route pe yeh middleware lagega:
1. Request header mein token dhundo
2. JWT verify karo
3. Valid? req.user mein user data daalo
4. Invalid? 401 return karo
```

## Frontend Flow
- Login page — form submit karta hai POST /api/auth/login
- Token localStorage mein save hota hai
- AuthContext globally token store karta hai
- Har Axios request mein token header mein jaata hai
- Logout — token delete hota hai, redirect login

## Routes Needed Before This Feature
- Koi nahi — yeh pehla feature hai

## APIs
```
POST /api/auth/register
POST /api/auth/login
POST /api/auth/logout
GET  /api/auth/me        — current user info
```

---

---

# 6. Feature 2: Code Editor (Monaco)

## Kya Karta Hai
Browser mein VS Code jaisa code editor — syntax highlighting, autocomplete, line numbers, multiple file tabs, file explorer.

## Prerequisites
- Authentication complete hona chahiye
- Project create hona chahiye (Feature 5 ke baad ya saath)
- File model MongoDB mein hona chahiye

## Backend Flow

### File Operations
```
GET  /api/projects/:id/files     — project ki saari files
POST /api/projects/:id/files     — nayi file banana
PUT  /api/files/:id              — file content update karna
DELETE /api/files/:id            — file delete karna
```

Jab file save hoti hai — content MongoDB ke File document mein store hota hai.

## Frontend Flow

### Monaco Editor Setup
```
1. @monaco-editor/react install karo
2. CodeEditor.jsx component banao
3. Props: language, value, onChange
4. onChange mein — debounce lagao (500ms)
   — har keystroke pe save mat karo — server pe load padega
   — 500ms baad save karo
```

### File Explorer
```
FileExplorer.jsx — left sidebar
- Project ki files list karo
- Click pe file open ho tab mein
- Right click — rename, delete options
- "+" button — nayi file banana
```

### Tab Bar
```
TabBar.jsx — top mein tabs
- Multiple files ek saath open reh sakti hain
- Active file highlighted
- X button — tab close karna
```

### Language Detection
```
File extension se language detect karo:
.js  → javascript
.py  → python
.jsx → javascript (react)
.ts  → typescript
.css → css
.html → html
```

## Key Implementation Detail
Monaco Editor React mein use karna bahut simple hai:
```
npm install @monaco-editor/react

<Editor
  height="90vh"
  language="javascript"
  value={code}
  onChange={handleChange}
  theme="vs-dark"
/>
```

Yeh seedha VS Code ka engine hai — sab kuch built-in hai.

---

---

# 7. Feature 3: Real-Time Collaboration (Yjs + Socket.io)

## Kya Karta Hai
Ek file pe multiple log ek saath code likh sakte hain — Google Docs jaisa. Dusron ke cursors dikh rahe hain. Koi conflict nahi.

## Yeh Sabse Complex Feature Hai — Dhyan Se Padh

## Prerequisites
- Authentication complete
- Monaco Editor working
- Socket.io setup hona chahiye

## Kya Hai Yjs?
Yjs ek library hai jo "Conflict-free Replicated Data Type (CRDT)" implement karti hai. Matlab — agar tu aur Rahul ek saath same line edit karte hain — Yjs khud decide karta hai final result kya hoga — bina conflict ke. Tujhe yeh algorithm nahi likhna.

## Backend Flow — Socket.io + Yjs

### Socket.io Server Setup
```
server.js mein:
const io = require("socket.io")(server)
const { setupCollaboration } = require("./sockets/collaboration")
setupCollaboration(io)
```

### collaboration.js — Yjs Sync
```
Jab user project join kare:
1. Socket room mein add karo (project ID ke naam se)
2. Yjs document server pe maintain karo (file ke liye)

Jab user code change kare:
1. Yjs update client se aata hai (binary data)
2. Server ye update broadcast karta hai baaki sabko
3. Baaki sab receive karke apna editor update karte hain

Jab user cursor move kare:
1. Cursor position socket se send hoti hai
2. Server baaki sabko bhejta hai
3. Unka cursor screen pe dikh jaata hai
```

## Frontend Flow

### Yjs + Monaco Integration
```
npm install yjs y-websocket @monaco-editor/react

1. Yjs document banao file ke liye
2. Monaco editor ko Yjs se bind karo
3. Jab bhi koi likhta hai — Yjs automatically sync karta hai
4. Socket.io se server se connected rehta hai
```

### Cursor Overlay
```
CursorOverlay.jsx:
- Har team member ka cursor alag color ka
- Cursor ke upar naam dikh raha hai
- Socket.io se real-time position receive hoti hai
```

## Key Points For Interview
- "Maine Yjs use ki kyunki CRDT algorithm khud implement karna 2 mahine ka kaam tha"
- "Yjs har change ko Operation ke roop mein track karti hai — sirf diff bhejti hai — poora document nahi"
- "Socket.io rooms use ki — sirf usi project ke users ko update milta hai"

---

---

# 8. Feature 4: Code Execution (Piston API)

## Kya Karta Hai
User code likhta hai — Run button dabata hai — output screen pe aa jaata hai. Bilkul Replit jaisa.

## Prerequisites
- Monaco Editor working
- Authentication complete
- Internet access (Piston API free external service hai)

## Piston API Kya Hai?
Free API hai jo code safely run karti hai — sandboxed environment mein. 50+ languages support karti hai. Koi API key nahi chahiye basic use ke liye.

## Backend Flow

```
POST /api/execute

Controller:
1. Request mein se code aur language lo
2. Piston API ko POST request karo:
   URL: https://emkc.org/api/v2/piston/execute
   Body: {
     language: "javascript",
     version: "*",
     files: [{ content: "console.log('hello')" }]
   }
3. Piston ka response lo
4. Output frontend ko return karo
```

## Frontend Flow

```
RunOutput.jsx:
1. Run button click hota hai
2. Current file ka code + language backend ko bhejo
3. Response mein output aata hai
4. Output panel mein show karo
5. Error? Red color mein show karo
6. Success? Green color mein
```

## Supported Languages (Automatically)
JavaScript, Python, Java, C++, C, Ruby, Go, Rust, PHP — Piston khud handle karta hai.

## Security Note For Interview
"Maine code directly server pe run nahi kiya — Piston API use ki kyunki usme sandboxing built-in hai — malicious code server ko damage nahi kar sakta"

---

---

# 9. Feature 5: Branch Isolation (Feature Lanes)

## Kya Karta Hai
Har team member apni "Feature Lane" mein kaam karta hai. Jab main sirf apna feature test karna chahe — dusron ka half-done code mujhe affect nahi karta.

## Real World Analogy
Git branches jaisa concept hai — but yahan visual aur simple hai. Tujhe git commands nahi chalane — bas lane select karo.

## Prerequisites
- Authentication complete
- Project system working
- File system working

## Backend Flow

```
Lane ka data Project model mein store hoga:

Project {
  lanes: [
    {
      id
      name: "Payment Gateway"
      createdBy: User._id
      files: [File._id]   — is lane ke specific files
      isActive: Boolean
    }
  ]
}

APIs:
POST /api/projects/:id/lanes        — nayi lane banana
GET  /api/projects/:id/lanes        — saari lanes
PUT  /api/projects/:id/lanes/:laneId — lane switch karna
DELETE /api/projects/:id/lanes/:laneId
```

## Frontend Flow

```
BranchLane.jsx — top bar mein dropdown:
- "Main" lane default hai
- User nayi lane bana sakta hai — "Payment Gateway"
- Lane switch karne pe — us lane ki files load hoti hain
- Baaki logon ki lanes alag hain — unke changes tujhe affect nahi karte

Jab Run karo:
- Sirf current lane ki files run hoti hain
- Baaki lanes ka code is run mein nahi hoga
```

## Interview Mein Explain Kaise Karein
"Branch isolation basically file sets ko separate rakhti hai. Har lane ka apna file state hai MongoDB mein. Jab main apni lane mein hun — sirf woh files load hoti hain. Dusri lanes ka code merge nahi hota jab tak manually merge na karo."

---

---

# 10. Feature 6: Team Chat

## Kya Karta Hai
Project ke andar ek WhatsApp jaisa chat — sirf us project ke members ke liye. File bhi attach kar sakte hain.

## Prerequisites
- Authentication complete
- Socket.io server running
- Cloudinary setup (file attachments ke liye)

## Backend Flow

### REST APIs
```
GET  /api/projects/:id/messages     — purane messages load karna
POST /api/projects/:id/messages     — message bhejnaa (with optional file)
```

### Socket.io Events
```
Client → Server:
"send_message" : { projectId, content, fileAttachment }

Server → All clients in room:
"new_message" : { sender, content, fileAttachment, createdAt }
```

### Message Flow
```
1. User message type karta hai
2. "Send" click hota hai
3. Socket.io event fire hota hai
4. Server MongoDB mein save karta hai
5. Saare project members ko broadcast karta hai
6. Unki screen pe message appear ho jaata hai
```

## Frontend Flow

```
ChatPanel.jsx:
- Left side mein ya bottom mein panel
- Messages list — scroll hota hai
- Purane messages page load pe REST API se aate hain
- Naye messages Socket.io se real-time aate hain
- Attachment button — file upload ke liye

MessageInput.jsx:
- Text input
- Emoji button (optional)
- File attach button
- Send button
```

---

---

# 11. Feature 7: File Sharing (Multer + Cloudinary)

## Kya Karta Hai
Team members files share kar sakte hain — images, PDFs, ZIPs — project ke andar. Preview bhi milti hai.

## Prerequisites
- Authentication complete
- Cloudinary account aur API keys
- MongoDB file schema ready

## Backend Flow

### Multer Setup (middleware)
```
upload.middleware.js:

const multer = require("multer")
const storage = multer.memoryStorage()    // file memory mein rakhta hai temporarily
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
})
```

### Upload Flow
```
POST /api/projects/:id/files/upload

1. Multer file receive karta hai (memory mein)
2. Cloudinary pe upload karta hai:
   - Image hai? — thumbnail bhi generate karo
   - PDF hai? — as-is store karo
3. Cloudinary URL wapas aata hai
4. MongoDB mein File document save karo:
   { name, cloudinaryUrl, uploadedBy, project }
5. Response mein file info return karo
```

### File List
```
GET /api/projects/:id/files

1. Project ki saari files MongoDB se fetch karo
2. Name, URL, uploader, date — sab return karo
```

## Frontend Flow

```
FileUpload.jsx:
- Drag and drop area
- Ya "Browse" button
- Upload progress bar
- Success — file list mein appear ho jaata hai

FileList.jsx:
- Grid view — files aur thumbnails
- Click pe preview (image/PDF)
- Download button
- Delete button (owner/admin only)
```

---

---

# 12. Feature 8: Todo List

## Kya Karta Hai
Project ka shared todo list — tasks assign kar sakte hain, tick kar sakte hain — real-time mein sab update hota hai.

## Prerequisites
- Authentication complete
- Socket.io running (real-time tick ke liye)

## Backend Flow

```
GET    /api/projects/:id/todos        — saare todos
POST   /api/projects/:id/todos        — nayi task banana
PUT    /api/todos/:id                 — task update (tick/untick, edit)
DELETE /api/todos/:id                 — task delete

Jab tick hota hai:
1. PUT /api/todos/:id { status: "done" }
2. MongoDB update hota hai
3. Socket.io event fire: "todo_updated"
4. Saare members ko broadcast
5. Unki screen pe bhi tick dikh jaata hai
```

## Frontend Flow

```
TodoPanel.jsx:
- Task list
- Har task pe: checkbox + title + assignee name
- Checkbox click — tick/untick
- "Add Task" button — input field + assignee dropdown
- Real-time — jab koi aur tick kare — turant update

TodoItem.jsx:
- Single task component
- Strike-through animation jab done ho
- Assignee avatar
- Delete button
```

---

---

# 13. Feature 9: Smart Notifications

## Kya Karta Hai
3 types ki notifications:
1. In-app real-time — jab mention ho, task update ho
2. Email digest — daily/weekly summary
3. Redis mein notification queue — fast delivery

## Prerequisites
- Authentication complete
- Socket.io running
- Redis connected
- Nodemailer setup
- Kafka running (activity events ke liye)

## Kafka Ka Role

```
Har important action ek Kafka event produce karta hai:
- Todo complete hua → "todo.completed" topic
- File upload hui → "file.uploaded" topic
- Message mein mention hua → "chat.mention" topic

Kafka Consumer yeh events consume karta hai:
- Notification MongoDB mein save karta hai
- Redis mein push karta hai (fast delivery)
- Socket.io se user ko deliver karta hai
```

## Backend Flow

### In-App Notification
```
1. Koi action hota hai (task update, mention)
2. Kafka producer event bhejta hai
3. Kafka consumer receive karta hai
4. Redis list mein push karta hai: "notifications:userId"
5. Socket.io se user ko emit karta hai: "new_notification"
6. MongoDB mein save karta hai
```

### Email Digest
```
Cron job daily raat ko chalega:
1. Saare users ke liye
2. Last 24 ghante ki activities MongoDB se nikalo
3. Nodemailer se email bhejo:
   "Aaj teri team ne 3 tasks complete kiye,
    2 files upload ki, 5 messages aaye"
```

## Frontend Flow

```
NotificationBell.jsx — top right corner:
- Bell icon
- Red badge — unread count
- Click pe dropdown khulta hai

NotificationList.jsx:
- List of recent notifications
- Click pe relevant page pe jaata hai
- "Mark all read" button
```

## Email Invite Flow (Nodemailer)
```
Owner ne email enter ki → invite karna chahta hai

Backend:
1. JWT token generate karo (expiry 24 ghante)
2. Redis mein store karo: "invite:token" = projectId
3. Nodemailer se email bhejo with link:
   https://devsync.com/invite?token=xyz

Jab link click ho:
1. Token verify karo Redis se
2. User already registered? — directly project mein add
3. Naya user? — register page pe bhejo, phir project join
4. Redis se token delete karo (one-time use)
```

---

---

# 14. Frontend Flow — Page by Page

## Page 1: Login / Register
```
URL: /login, /register
Components: LoginForm, RegisterForm
API Calls: POST /auth/login, POST /auth/register
After Success: Dashboard pe redirect
```

## Page 2: Dashboard
```
URL: /dashboard
Components: ProjectList, CreateProjectModal
API Calls: GET /projects (user ke saare projects)
Actions:
  - Project card click → ProjectRoom pe jaao
  - "New Project" → modal khulta hai → POST /projects
  - Invite pending? — notification dikhti hai
```

## Page 3: ProjectRoom (Main Page)
```
URL: /projects/:id
Yeh sabse important page hai — yahan sab kuch hai

Layout:
┌─────────────────────────────────────────────────────┐
│  Header: Project Name | Lane Selector | Members | Bell│
├──────────┬──────────────────────────────┬────────────┤
│          │                              │            │
│  File    │    Monaco Code Editor        │  Chat /    │
│ Explorer │                              │  Todo /    │
│          │                              │  Files     │
│          ├──────────────────────────────│  Panel     │
│          │    Run Output Panel          │            │
└──────────┴──────────────────────────────┴────────────┘

Jab page load ho:
1. Socket.io connect karo project room mein
2. Files load karo (GET /projects/:id/files)
3. Chat history load karo (GET /projects/:id/messages)
4. Todos load karo (GET /projects/:id/todos)
5. Yjs document sync shuru ho
6. Notifications subscribe karo
```

---

---

# 15. Backend Flow — API by API

## Complete API List

### Auth Routes
```
POST /api/auth/register
POST /api/auth/login
POST /api/auth/logout
GET  /api/auth/me
```

### Project Routes
```
GET    /api/projects              — user ke saare projects
POST   /api/projects              — nayi project
GET    /api/projects/:id          — single project detail
DELETE /api/projects/:id          — project delete (owner only)
POST   /api/projects/:id/invite   — member invite karna
GET    /api/projects/:id/members  — members list
DELETE /api/projects/:id/members/:userId — member remove
```

### File Routes
```
GET    /api/projects/:id/files           — saari files
POST   /api/projects/:id/files           — nayi code file
POST   /api/projects/:id/files/upload    — binary file upload
GET    /api/files/:id                    — single file content
PUT    /api/files/:id                    — file content save
DELETE /api/files/:id                    — file delete
```

### Todo Routes
```
GET    /api/projects/:id/todos    — saare todos
POST   /api/projects/:id/todos    — nayi task
PUT    /api/todos/:id             — update (tick/edit)
DELETE /api/todos/:id             — delete
```

### Message Routes
```
GET  /api/projects/:id/messages   — chat history
POST /api/projects/:id/messages   — message send
```

### Notification Routes
```
GET  /api/notifications           — user ki notifications
PUT  /api/notifications/read-all  — sab read mark karo
```

### Execute Route
```
POST /api/execute     — code run karna (Piston API)
```

## Socket.io Events

### Client → Server
```
"join_project"      — project room join karna
"leave_project"     — room leave karna
"code_change"       — Yjs update (code edit)
"cursor_move"       — cursor position
"send_message"      — chat message
"todo_update"       — todo tick/untick
```

### Server → Client
```
"user_joined"       — koi join kiya
"user_left"         — koi gaya
"code_update"       — kisi aur ka code change
"cursor_update"     — kisi ka cursor move kiya
"new_message"       — nayi chat message
"todo_updated"      — todo status change
"new_notification"  — real-time notification
```

---

---

# 16. Implementation Sequence — Week by Week

## Week 1-2: Foundation
```
Day 1-3:
  - React project setup (Vite)
  - Node/Express server setup
  - MongoDB connect karo
  - Redis connect karo
  - Basic folder structure banao

Day 4-7:
  - User model banao
  - Auth APIs banao (register, login)
  - JWT middleware
  - Login/Register pages frontend mein

Day 8-14:
  - Project model banao
  - Project CRUD APIs
  - Dashboard page
  - Socket.io basic setup (sirf connection)
```

## Week 3-4: Core Editor
```
Day 15-18:
  - Monaco Editor React mein install aur embed karo
  - File model aur APIs
  - File explorer component
  - Tab bar component
  - Files MongoDB mein save karo

Day 19-21:
  - Piston API integrate karo
  - Run button
  - Output panel

Day 22-28:
  - Yjs install karo
  - Monaco + Yjs bind karo
  - Socket.io se Yjs sync karo
  - 2 browser tabs mein test karo — real-time kaam kare
```

## Week 5-6: Collaboration Features
```
Day 29-35:
  - Cursor overlay — dusron ke cursors dikhao
  - Branch isolation (Feature Lanes) banao
  - Lane APIs aur frontend

Day 36-42:
  - Team chat — Socket.io events
  - Chat UI — ChatPanel, MessageInput
  - Chat history — REST API
```

## Week 7: Files + Todos + Notifications
```
Day 43-46:
  - Multer + Cloudinary setup
  - File upload API
  - FileUpload component
  - FileList component

Day 47-49:
  - Todo model aur APIs
  - TodoPanel component
  - Real-time todo sync via Socket.io

Day 50-52:
  - Nodemailer setup
  - Email invite flow
  - In-app notifications (Socket.io)
  - Notification bell component
```

## Week 8: Kafka + Polish + Deploy
```
Day 53-55:
  - Kafka setup (producer + consumer)
  - Activity events Kafka se route karo
  - Email digest cron job

Day 56-58:
  - UI polish — responsive, loading states, error handling
  - Toast notifications
  - Empty states

Day 59-60:
  - Deploy backend (Railway ya Render — free)
  - Deploy frontend (Vercel — free)
  - Cloudinary, MongoDB Atlas production setup
  - README likhna — screenshots, features, setup guide
```

---

---

# Bonus: Interview Mein Yeh Questions Aayenge

## Architecture Questions
- "Kafka kyun use ki — directly MongoDB mein kyun nahi likha?"
- "Redis aur MongoDB mein notification ka data kaise divide kiya?"
- "Yjs aur OT algorithm mein kya difference hai?"

## Real-Time Questions
- "Agar 100 log ek saath ek file edit karein — kya hoga?"
- "Socket.io rooms kaise kaam karte hain?"
- "Yjs conflict resolution kaise karta hai?"

## Security Questions
- "User ka code kaise safely run kiya?"
- "JWT refresh token kaise handle kiya?"
- "Invite link expire kaise hota hai?"

## Scaling Questions
- "Agar bahut zyada users aayein — kya karna padega?"
- "Redis caching se kya fayda hua?"

---

*Document Version: 1.0 | DevSync Project | 2 Month Implementation Plan*
