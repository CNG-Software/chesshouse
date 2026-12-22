// The Settings form's account section: sign in with an emailed code, or who is signed in.
// Accounts are optional; a guest's progress is saved on the phone either way.
import SwiftUI

struct AccountSettingsSection: View {
    private var account: Account { Account.shared }

    private enum Step { case email, code }

    @State private var step: Step = .email
    @State private var email = ""
    @State private var code = ""
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?
    @FocusState private var focused: Bool

    var body: some View {
        Section {
            switch account.status {
            case .disabled:
                Text(
                    "Accounts aren't switched on in this build. Your progress is saved on this phone."
                )
                .foregroundStyle(Color.ch(.mutedForeground))
            case .loading:
                HStack {
                    ProgressView()
                    Text("Checking your account")
                        .foregroundStyle(Color.ch(.mutedForeground))
                }
                .frame(minHeight: 44)
            case .guest:
                guest
            case .signedIn(let address):
                signedIn(address)
            }
        } header: {
            Text("Account")
        }
        .onChange(of: account.status) { _, status in
            // Signed out (here or elsewhere): start the form afresh.
            if status == .guest && step == .code && !busy { reset() }
            if case .signedIn = status { reset() }
        }
    }

    // MARK: - Guest

    @ViewBuilder private var guest: some View {
        Text("Sign in to keep your progress on every device.")
            .foregroundStyle(Color.ch(.mutedForeground))
        switch step {
        case .email:
            TextField("Email", text: $email)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.send)
                .focused($focused)
                .onSubmit { Task { await sendCode() } }
                .frame(minHeight: 44)
                .accessibilityIdentifier("account-email")
            feedback
            Button {
                Task { await sendCode() }
            } label: {
                buttonLabel("Email me a sign-in code")
            }
            .disabled(busy || email.trimmingCharacters(in: .whitespaces).isEmpty)
            .accessibilityIdentifier("account-send-code")
        case .code:
            Text("We sent a code to \(email). Enter it here.")
                .foregroundStyle(Color.ch(.foreground))
            TextField("Code", text: $code)
                .textContentType(.oneTimeCode)
                .keyboardType(.numberPad)
                .font(.body.monospacedDigit())
                .focused($focused)
                .onChange(of: code) { _, next in
                    let digits = String(next.filter(\.isNumber).prefix(8))
                    if digits != next { code = digits }
                }
                .frame(minHeight: 44)
                .accessibilityIdentifier("account-code")
            feedback
            Button {
                Task { await verify() }
            } label: {
                buttonLabel("Sign in")
            }
            .disabled(busy || !(6...8).contains(code.count))
            .accessibilityIdentifier("account-verify")
            Button {
                Task { await sendCode(again: true) }
            } label: {
                Text("Send a new code")
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            }
            .disabled(busy)
            Button {
                reset()
                focused = true
            } label: {
                Text("Use a different email")
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            }
            .disabled(busy)
        }
    }

    @ViewBuilder private var feedback: some View {
        if let error {
            Text(error)
                .foregroundStyle(Color.ch(.destructive))
                .accessibilityIdentifier("account-error")
        } else if let notice {
            Text(notice).foregroundStyle(Color.ch(.mutedForeground))
        }
    }

    private func buttonLabel(_ title: String) -> some View {
        HStack {
            Text(title)
            Spacer()
            if busy { ProgressView() }
        }
        .frame(minHeight: 44)
    }

    // MARK: - Signed in

    @ViewBuilder private func signedIn(_ address: String) -> some View {
        Text(address.isEmpty ? "Signed in" : "Signed in as \(address)")
            .foregroundStyle(Color.ch(.foreground))
            .frame(minHeight: 44, alignment: .leading)
            .accessibilityIdentifier("account-signed-in")
        Button(role: .destructive) {
            Task {
                busy = true
                await account.signOut()
                busy = false
            }
        } label: {
            Text("Sign out").frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
        .disabled(busy)
        .accessibilityIdentifier("account-sign-out")
    }

    // MARK: - Actions

    private func sendCode(again: Bool = false) async {
        guard !busy else { return }
        busy = true
        error = nil
        notice = nil
        let message = await account.sendCode(to: email)
        busy = false
        if let message {
            error = message
            return
        }
        email = email.trimmingCharacters(in: .whitespacesAndNewlines)
        code = ""
        step = .code
        focused = true
        if again { notice = "A new code is on its way." }
    }

    private func verify() async {
        guard !busy else { return }
        busy = true
        error = nil
        notice = nil
        let message = await account.verify(email: email, code: code)
        busy = false
        if let message { error = message }
    }

    private func reset() {
        step = .email
        code = ""
        error = nil
        notice = nil
    }
}
