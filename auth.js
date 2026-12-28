
/* ==========================================
   CHESS ARENA - ACCOUNT AUTHENTICATION
   CORRECTED VERSION
========================================== */

(() => {
    "use strict";

    const $ = id => document.getElementById(id);

    const db = window.chessArenaDB;

    // Check Supabase connection
    if (!db) {
        console.error("Supabase database is not connected.");

        const status = $("accountStatus");

        if (status) {
            status.textContent = "Database unavailable";
        }

        return;
    }

    // Check required HTML elements
    const requiredElements = [
        "authSection",
        "authForm",
        "loginBtn",
        "signupBtn",
        "logoutBtn",
        "authSubmitBtn",
        "authEmail",
        "authPassword",
        "authTitle",
        "authDescription",
        "authMessage",
        "authSwitchBtn",
        "authSwitchText",
        "displayNameGroup",
        "authDisplayName",
        "closeAuthBtn",
        "accountStatus"
    ];

    for (const id of requiredElements) {
        if (!$(id)) {
            console.error("Missing authentication HTML element:", id);
            return;
        }
    }

    const authSection = $("authSection");
    const authForm = $("authForm");

    let authMode = "login";

    /* ======================================
       SHOW AND HIDE AUTHENTICATION WINDOW
    ====================================== */

    function openAuth(mode) {

        authMode = mode;

        // IMPORTANT: Remove the CSS hidden class.
        authSection.classList.remove("hidden");

        // Also update the HTML hidden property.
        authSection.hidden = false;

        $("authTitle").textContent =
            mode === "signup"
                ? "Create your Chess Arena account"
                : "Welcome back";

        $("authDescription").textContent =
            mode === "signup"
                ? "Join Chess Arena and save your progress online."
                : "Log in to continue your chess journey.";

        $("authSubmitBtn").textContent =
            mode === "signup"
                ? "Create Account"
                : "Login";

        // Show or hide display name field.
        $("displayNameGroup").classList.toggle(
            "hidden",
            mode !== "signup"
        );

        $("displayNameGroup").hidden =
            mode !== "signup";

        $("authDisplayName").required =
            mode === "signup";

        $("authSwitchText").textContent =
            mode === "signup"
                ? "Already have an account?"
                : "Don't have an account?";

        $("authSwitchBtn").textContent =
            mode === "signup"
                ? "Login"
                : "Create Account";

        $("authMessage").textContent = "";
        $("authMessage").className = "auth-message";

        authForm.reset();

        // Put the cursor in the email field.
        setTimeout(() => {
            $("authEmail").focus();
        }, 100);
    }

    function closeAuth() {

        authSection.classList.add("hidden");

        authSection.hidden = true;

        authForm.reset();

        $("authMessage").textContent = "";
    }

    /* ======================================
       DISPLAY MESSAGES
    ====================================== */

    function showMessage(message, type = "") {

        const messageElement = $("authMessage");

        messageElement.textContent = message;

        messageElement.className =
            "auth-message " + type;
    }

    /* ======================================
       LOADING STATE
    ====================================== */

    function setLoading(loading) {

        const button = $("authSubmitBtn");

        button.disabled = loading;

        if (loading) {
            button.textContent = "Please wait...";
        } else {
            button.textContent =
                authMode === "signup"
                    ? "Create Account"
                    : "Login";
        }
    }

    /* ======================================
       NOTIFICATIONS
    ====================================== */

    function showToast(message) {

        const toast = $("toast");

        if (!toast) {
            alert(message);
            return;
        }

        toast.textContent = message;

        toast.classList.add("show");

        clearTimeout(showToast.timer);

        showToast.timer = setTimeout(() => {
            toast.classList.remove("show");
        }, 3000);
    }

    /* ======================================
       ACCOUNT DISPLAY
    ====================================== */

    function updateAccountDisplay(user, playerProfile = null) {

        const status = $("accountStatus");

        if (!user) {

            status.textContent = "Guest";

            $("loginBtn").classList.remove("hidden");
            $("signupBtn").classList.remove("hidden");

            $("logoutBtn").classList.add("hidden");

            $("loginBtn").hidden = false;
            $("signupBtn").hidden = false;
            $("logoutBtn").hidden = true;

            return;
        }

        const displayName =
            playerProfile?.display_name ||
            user.user_metadata?.display_name ||
            user.email;

        status.textContent = "Player: " + displayName;

        $("loginBtn").classList.add("hidden");
        $("signupBtn").classList.add("hidden");

        $("logoutBtn").classList.remove("hidden");

        $("loginBtn").hidden = true;
        $("signupBtn").hidden = true;
        $("logoutBtn").hidden = false;

        const profileName = $("profileName");

        if (profileName) {
            profileName.textContent = displayName;
        }
    }

    /* ======================================
       LOAD PLAYER PROFILE
    ====================================== */

    async function loadOnlineProfile(user) {

        const { data, error } = await db
            .from("profiles")
            .select("*")
            .eq("id", user.id)
            .maybeSingle();

        if (error) {
            console.error("Profile loading error:", error);

            updateAccountDisplay(user, null);

            return null;
        }

        if (!data) {
            console.warn(
                "No profile row found for this account."
            );

            updateAccountDisplay(user, null);

            return null;
        }

        updateAccountDisplay(user, data);

        return data;
    }

    /* ======================================
       REGISTRATION AND LOGIN
    ====================================== */

    authForm.addEventListener("submit", async event => {

        event.preventDefault();

        const email = $("authEmail").value.trim();

        const password = $("authPassword").value;

        const displayName =
            $("authDisplayName").value.trim();

        if (!email || !password) {

            showMessage(
                "Please enter your email and password.",
                "error"
            );

            return;
        }

        if (authMode === "signup" && !displayName) {

            showMessage(
                "Please enter your display name.",
                "error"
            );

            return;
        }

        setLoading(true);

        showMessage(
            authMode === "signup"
                ? "Creating your account..."
                : "Logging you in...",
            ""
        );

        try {

            if (authMode === "signup") {

                const { data, error } = await db.auth.signUp({

                    email: email,

                    password: password,

                    options: {
                        data: {
                            display_name: displayName
                        }
                    }

                });

                if (error) {
                    throw error;
                }

                if (data.session && data.user) {

                    await loadOnlineProfile(data.user);

                    closeAuth();

                    showToast(
                        "Your Chess Arena account has been created!"
                    );

                } else {

                    showMessage(
                        "Registration successful! Please check your email and confirm your account before logging in.",
                        "success"
                    );
                }

            } else {

                const { data, error } =
                    await db.auth.signInWithPassword({

                        email: email,

                        password: password

                    });

                if (error) {
                    throw error;
                }

                if (data.user) {

                    await loadOnlineProfile(data.user);

                    closeAuth();

                    showToast(
                        "Welcome back to Chess Arena!"
                    );
                }
            }

        } catch (error) {

            console.error("Authentication error:", error);

            showMessage(
                error.message || "Authentication failed.",
                "error"
            );

        } finally {

            setLoading(false);
        }
    });

    /* ======================================
       LOGIN BUTTON
    ====================================== */

    $("loginBtn").addEventListener("click", event => {

        event.preventDefault();

        openAuth("login");

    });

    /* ======================================
       CREATE ACCOUNT BUTTON
    ====================================== */

    $("signupBtn").addEventListener("click", event => {

        event.preventDefault();

        openAuth("signup");

    });

    /* ======================================
       CLOSE BUTTON
    ====================================== */

    $("closeAuthBtn").addEventListener("click", event => {

        event.preventDefault();

        closeAuth();

    });

    /* ======================================
       SWITCH LOGIN / SIGNUP
    ====================================== */

    $("authSwitchBtn").addEventListener("click", event => {

        event.preventDefault();

        openAuth(
            authMode === "signup"
                ? "login"
                : "signup"
        );

    });

    /* ======================================
       CLICK OUTSIDE MODAL TO CLOSE
    ====================================== */

    authSection.addEventListener("click", event => {

        if (event.target === authSection) {
            closeAuth();
        }

    });

    /* ======================================
       LOGOUT
    ====================================== */

    $("logoutBtn").addEventListener("click", async event => {

        event.preventDefault();

        try {

            const { error } = await db.auth.signOut();

            if (error) {
                throw error;
            }

            updateAccountDisplay(null, null);

            showToast("You have logged out.");

        } catch (error) {

            console.error("Logout error:", error);

            alert(
                "Logout failed: " + error.message
            );
        }
    });

    /* ======================================
       CHECK EXISTING LOGIN SESSION
    ====================================== */

    async function initializeAuthentication() {

        try {

            const { data, error } =
                await db.auth.getSession();

            if (error) {
                throw error;
            }

            if (data.session?.user) {

                await loadOnlineProfile(
                    data.session.user
                );

            } else {

                updateAccountDisplay(null, null);
            }

        } catch (error) {

            console.error(
                "Authentication initialization error:",
                error
            );

            $("accountStatus").textContent =
                "Account status unavailable";
        }
    }

    /* ======================================
       MONITOR LOGIN AND LOGOUT EVENTS
    ====================================== */

    db.auth.onAuthStateChange((event, session) => {

        if (event === "SIGNED_OUT") {

            updateAccountDisplay(null, null);

        } else if (event === "SIGNED_IN" && session?.user) {

            // Refresh the account display after login.
            updateAccountDisplay(session.user, null);

            // Load the profile after the auth event finishes.
            setTimeout(() => {
                loadOnlineProfile(session.user);
            }, 0);
        }

    });

    /* ======================================
       START AUTHENTICATION
    ====================================== */

    initializeAuthentication();

    console.log(
        "Chess Arena authentication loaded successfully."
    );

})();
