# Stats.jl — runs through `julia` (the runtime registry's Julia entry).
# Convention: camelCase variables, PascalCase functions.

# Compute the arithmetic mean.
function Mean(values)
    # Guard the empty vector.
    if (isempty(values))
        return 0.0
    end
    return sum(values) / length(values)
end

# Compute the population variance.
function Variance(values)
    # The mean centers the deviations.
    center = Mean(values)
    return sum((values .- center) .^ 2) / length(values)
end

# The demo entry point.
readings = [12.0, 14.0, 13.5, 15.5, 11.0]
println("mean: ", round(Mean(readings); digits=3))
println("variance: ", round(Variance(readings); digits=3))
