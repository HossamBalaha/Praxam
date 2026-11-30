// Widget.tsx — TSX highlights through the tsx grammar (kind "typescript").
// Convention: camelCase variables, PascalCase components.
import React from "react";

// The widget's props shape.
interface WidgetProps {
    // The headline line.
    title: string;
    // The highlight rows.
    items: string[];
}

// A small static widget.
export function Widget({title, items}: WidgetProps): React.JSX.Element {
    return (
        <section className="widget">
            <h2>{title}</h2>
            <ul>
                {items.map((item) => (
                    <li key={item}>{item}</li>
                ))}
            </ul>
        </section>
    );
}
