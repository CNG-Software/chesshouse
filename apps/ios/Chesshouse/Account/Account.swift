// THE auth module in the app (the twin of apps/web/lib/account.ts): who is signed in, sign in
// with an emailed one-time code, sign out. Accounts are optional: without a Supabase config
// (Account/Generated/SupabaseConfig.generated.swift) the status is `.disabled` and the app is
// guest-only, exactly like the website. The session lives in the Keychain (supabase-swift's
// default storage), so a learner stays signed in across launches. Only the publishable key is
// used; never a service-role key (non-negotiable 7).
import Foundation
import Observation
import Supabase

enum AccountStatus: Equatable {
    case disabled, loading, guest
    case signedIn(email: String)
}

@MainActor @Observable final class Account {
    static let shared = Account()

    private(set) var status: AccountStatus

    // The signed-in user's id, for ProgressSync (every row it writes carries it, RLS checks it).
    @ObservationIgnored private(set) var userID: UUID?
    @ObservationIgnored private var userListeners: [(UUID?) -> Void] = []
    @ObservationIgnored private var started = false
    @ObservationIgnored private var cachedClient: SupabaseClient?

    init() {
        status = Self.config == nil ? .disabled : .loading
    }

    // MARK: - Client

    private static var config: (url: URL, key: String)? {
        guard let raw = SupabaseConfig.url, let key = SupabaseConfig.publishableKey,
            !key.isEmpty, let url = URL(string: raw), url.scheme == "https" || url.scheme == "http"
        else { return nil }
        return (url, key)
    }

    // Created on first use, and only when the build has a config.
    var client: SupabaseClient? {
        if let cachedClient { return cachedClient }
        guard let config = Self.config else { return nil }
        let client = SupabaseClient(
            supabaseURL: config.url, supabaseKey: config.key,
            options: SupabaseClientOptions(
                // Emit the stored session at once; supabase-swift refreshes it behind the scenes
                // and sends `.signedOut` if that fails.
                auth: .init(emitLocalSessionAsInitialSession: true)))
        cachedClient = client
        return client
    }

    // MARK: - Status

    // Starts following the auth state. Idempotent; AppServices.start() calls it at launch.
    func start() {
        guard !started else { return }
        started = true
        guard let client else {
            status = .disabled
            return
        }
        Task { [weak self] in
            for await (_, session) in client.auth.authStateChanges {
                self?.apply(session)
            }
        }
    }

    private func apply(_ session: Session?) {
        // An expired stored session is still emitted first; the refresh that follows either
        // signs it in properly (.tokenRefreshed) or out (.signedOut). Treat it as signed in
        // meanwhile, as the website does with its stored session.
        guard let user = session?.user else {
            set(.guest, id: nil)
            return
        }
        set(.signedIn(email: user.email ?? ""), id: user.id)
    }

    private func set(_ next: AccountStatus, id: UUID?) {
        let prev = userID
        if status != next { status = next }
        userID = id
        // Token refreshes re-fire the stream; only a different user counts as a change.
        if prev != id { for l in userListeners { l(id) } }
    }

    // Called with the user id on sign-in (and at once when already signed in), nil on sign-out.
    func onUserChange(_ listener: @escaping (UUID?) -> Void) {
        userListeners.append(listener)
        if let userID { listener(userID) }
    }

    // MARK: - Sign in and out

    // Emails a one-time code. The first sign-in creates the account, like the website.
    func sendCode(to email: String) async -> String? {
        guard let client else { return Self.disabledMessage }
        let email = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard Self.looksLikeEmail(email) else { return "Enter a valid email address." }
        do {
            try await client.auth.signInWithOTP(email: email, shouldCreateUser: true)
            return nil
        } catch {
            return Self.message(for: error)
        }
    }

    // Checks the code from the email. nil = signed in.
    func verify(email: String, code: String) async -> String? {
        guard let client else { return Self.disabledMessage }
        let email = email.trimmingCharacters(in: .whitespacesAndNewlines)
        let code = code.filter(\.isNumber)
        guard (6...8).contains(code.count) else { return "Enter the code from the email." }
        do {
            let response = try await client.auth.verifyOTP(email: email, token: code, type: .email)
            // The stream reports the new session too; apply it now so the UI doesn't flicker.
            if case .session(let session) = response { apply(session) }
            return nil
        } catch {
            return Self.message(for: error)
        }
    }

    // Signs out on this phone. Local progress stays, as on the website.
    func signOut() async {
        guard let client else { return }
        do {
            try await client.auth.signOut(scope: .local)
        } catch {
            // Offline: the local session is cleared regardless (scope .local).
        }
        apply(nil)
    }

    // MARK: - Messages

    static let disabledMessage = "Accounts aren't switched on in this build."

    static func looksLikeEmail(_ s: String) -> Bool {
        let parts = s.split(separator: "@", omittingEmptySubsequences: false)
        return parts.count == 2 && !parts[0].isEmpty && parts[1].contains(".")
            && !parts[1].hasPrefix(".") && !parts[1].hasSuffix(".") && !s.contains(" ")
    }

    // Plain sentences for the learner instead of SDK errors.
    static func message(for error: Error) -> String {
        if let urlError = error as? URLError {
            switch urlError.code {
            case .notConnectedToInternet, .networkConnectionLost, .timedOut,
                .cannotConnectToHost, .cannotFindHost, .dataNotAllowed:
                return "You're offline. Check your connection and try again."
            default:
                return "Couldn't reach the server. Try again in a moment."
            }
        }
        if let auth = error as? AuthError {
            switch auth.errorCode {
            case .otpExpired:
                return "That code is wrong or has expired. Check the email or send a new code."
            case .overEmailSendRateLimit, .overRequestRateLimit:
                return "Too many tries. Wait a minute, then try again."
            case .validationFailed:
                return "Enter a valid email address."
            case .signupDisabled, .otpDisabled:
                return "Sign-in by email isn't available right now."
            default:
                let text = auth.message.trimmingCharacters(in: .whitespacesAndNewlines)
                return text.isEmpty ? "Something went wrong. Try again." : text
            }
        }
        return "Something went wrong. Try again."
    }
}
