
/* ==========================================
   CHESS ARENA - SUPABASE DATABASE CONNECTION
========================================== */

// 1. SUPABASE PROJECT DETAILS
// Replace these two values with your actual details.
// NEVER put your Supabase Secret Key here.

const SUPABASE_URL = "https://gorjusjtbdvdyiijcrfh.supabase.co";

const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_BJpScNmXdZr8mZerwowPLg_-4yhyaqT";


// 2. INITIALIZE SUPABASE

if (!window.supabase) {
    throw new Error(
        "Supabase library not loaded. Check your index.html script links."
    );
}

const { createClient } = window.supabase;

const chessSupabase = createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    {
        auth: {
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: true
        }
    }
);

// Make the database available to other JavaScript files.
window.chessArenaDB = chessSupabase;


// 3. REGISTER A NEW PLAYER

window.registerChessPlayer = async function (
    displayName,
    email,
    password
) {
    const { data, error } = await chessSupabase.auth.signUp({
        email: email,
        password: password,
        options: {
            data: {
                display_name: displayName
            }
        }
    });

    if (error) {
        console.error("Registration error:", error);
        throw error;
    }

    return data;
};


// 4. LOGIN PLAYER

window.loginChessPlayer = async function (email, password) {
    const { data, error } =
        await chessSupabase.auth.signInWithPassword({
            email: email,
            password: password
        });

    if (error) {
        console.error("Login error:", error);
        throw error;
    }

    return data;
};


// 5. LOGOUT PLAYER

window.logoutChessPlayer = async function () {
    const { error } = await chessSupabase.auth.signOut();

    if (error) {
        console.error("Logout error:", error);
        throw error;
    }

    return true;
};


// 6. GET CURRENT LOGGED-IN PLAYER

window.getCurrentChessPlayer = async function () {
    const { data, error } = await chessSupabase.auth.getUser();

    if (error) {
        console.error("User retrieval error:", error);
        throw error;
    }

    return data.user;
};


// 7. GET PLAYER PROFILE

window.getChessPlayerProfile = async function () {
    const user = await window.getCurrentChessPlayer();

    if (!user) {
        throw new Error("Please log in first.");
    }

    const { data, error } = await chessSupabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .single();

    if (error) {
        console.error("Profile retrieval error:", error);
        throw error;
    }

    return data;
};


// 8. UPDATE PLAYER DISPLAY NAME

window.updateChessPlayerName = async function (displayName) {
    const user = await window.getCurrentChessPlayer();

    if (!user) {
        throw new Error("Please log in first.");
    }

    const { data, error } = await chessSupabase
        .from("profiles")
        .update({
            display_name: displayName
        })
        .eq("id", user.id)
        .select()
        .single();

    if (error) {
        console.error("Profile update error:", error);
        throw error;
    }

    return data;
};


// 9. TEST DATABASE CONNECTION

window.testChessDatabase = async function () {
    const { data, error } = await chessSupabase
        .from("profiles")
        .select("id")
        .limit(1);

    if (error) {
        console.error("Database connection failed:", error);
        throw error;
    }

    console.log("Chess Arena database connection successful!");

    return data;
};


// 10. CHECK AUTHENTICATION SESSION

window.checkChessSession = async function () {
    const { data, error } = await chessSupabase.auth.getSession();

    if (error) {
        console.error("Session check failed:", error);
        throw error;
    }

    return data.session;
};


// 11. INITIALIZATION MESSAGE

console.log("Chess Arena Supabase client initialized successfully.");
