import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "DHIS2 Credentials",
      credentials: {
        username: { label: "Username", type: "text", placeholder: "admin" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.username || !credentials?.password) {
          return null;
        }

        const DHIS2_URL = process.env.NEXT_PUBLIC_DHIS2_URL || "http://localhost:8080";
        
        try {
          const res = await fetch(`${DHIS2_URL}/api/me?fields=id,name,email,userRoles[id,name],userCredentials[userRoles[id,name]]`, {
            headers: {
              Authorization: `Basic ${Buffer.from(
                `${credentials.username}:${credentials.password}`
              ).toString("base64")}`,
            },
          });

          if (res.ok) {
            const user = await res.json();
            return {
              id: user.id,
              name: user.name,
              email: user.email,
              username: credentials.username,
              token: Buffer.from(`${credentials.username}:${credentials.password}`).toString("base64"),
              roles: (user.userRoles || user.userCredentials?.userRoles || []).map((r: any) => r.name),
            };
          }
        } catch (error) {
          console.error("DHIS2 Authentication Error:", error);
        }

        return null;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.dhis2Token = (user as any).token;
        token.roles = (user as any).roles;
        token.username = (user as any).username;
      }
      return token;
    },
    async session({ session, token }) {
      (session.user as any).dhis2Token = token.dhis2Token;
      (session.user as any).roles = token.roles;
      (session.user as any).username = token.username;
      return session;
    },
  },
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login", 
  }
};
