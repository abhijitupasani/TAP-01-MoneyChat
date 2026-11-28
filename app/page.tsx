export default function Home() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-black text-white">
      <div className="text-center">
        <h1 className="text-5xl font-bold">MoneyChat</h1>
        <p className="mt-4 text-gray-400">
          Track money by chatting.
        </p>

        <button className="mt-8 px-6 py-3 bg-green-500 rounded-xl font-semibold">
          Get Started
        </button>
      </div>
    </main>
  );
}
