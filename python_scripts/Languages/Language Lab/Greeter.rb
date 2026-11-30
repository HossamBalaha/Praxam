# Greeter.rb — runs through `ruby` (the runtime registry's Ruby entry).
# Convention: camelCase variables, PascalCase classes and methods.
class Greeter
  # Build a greeter with a fixed salutation.
  def Initialize(salutation)
    @salutation = salutation
  end

  # Greet every name in the list.
  def GreetAll(names)
    names.map { |name| "#{@salutation}, #{name}!" }
  end
end

# The demo entry point.
greeter = Greeter.new("Hello")
greetings = greeter.GreetAll(["Praxis", "Ruby", "World"])
greetings.each { |greeting| puts greeting }
