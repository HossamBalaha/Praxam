// Greeter.kt — runs through `kotlinc -script` (the runtime registry's Kotlin entry).
// Convention: camelCase variables, PascalCase classes.

// One immutable guest record.
data class Guest(val name: String, val visits: Int)

// Render the guest list.
fun RenderGuests(guests: List<Guest>): String =
    guests.joinToString("\n") { guest -> "${guest.name} x${guest.visits}" }

// The demo entry point.
fun main() {
    val guests = listOf(
        Guest("Praxis", 3),
        Guest("Ada", 2),
        Guest("Grace", 1),
    )
    println(RenderGuests(guests))
}
